"""Citizen Data Exposure Check: email breach search, domain monitoring, alerts.

Every route here requires an authenticated citizen session (require_citizen).
Staff, reviewers, officers and administrators have no route into this data;
the administrator-only domain-provider configuration lives in admin.py and
never returns citizen exposure results.
"""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, require_citizen
from app.core.security import decrypt_exposure
from app.models import (
    CitizenUser,
    ExposureAlert,
    ExposureCheck,
    MonitoredDomain,
    MonitoredEmail,
)
from app.services.domain_verification import regenerate_token, register_domain, verify_domain
from app.services.exposure import (
    delete_monitored_email,
    enable_email_monitoring,
    normalize_email,
    run_email_check,
    set_monitoring_status,
)
from app.services.exposure_rate_limit import RateLimitExceeded
from app.services.xposedornot import ProviderRateLimited, ProviderUnavailable

router = APIRouter(prefix="/exposure", tags=["exposure"])
Citizen = Annotated[CitizenUser, Depends(require_citizen)]


class EmailCheckIn(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    confirmed_authorized: bool
    save_result: bool = False


class DomainIn(BaseModel):
    domain: str = Field(min_length=3, max_length=255)


class MonitoringStatusIn(BaseModel):
    status: str = Field(pattern="^(active|paused|disabled)$")


def _email_monitoring_authorized() -> bool:
    from app.core.config import settings

    return settings().xon_continuous_monitoring_enabled


@router.post("/email/check")
def email_check(payload: EmailCheckIn, db: DB, citizen: Citizen):
    if not payload.confirmed_authorized:
        raise HTTPException(400, "Confirm that this email address belongs to you or that you are authorized to check it")
    try:
        normalize_email(payload.email)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    try:
        summary = run_email_check(db, citizen, payload.email, save=payload.save_result)
    except RateLimitExceeded as exc:
        raise HTTPException(429, str(exc))
    except ProviderRateLimited as exc:
        raise HTTPException(429, str(exc))
    except ProviderUnavailable as exc:
        raise HTTPException(503, str(exc))
    return {
        **summary,
        "attribution": "Breach intelligence provided by XposedOrNot.",
        "attribution_url": "https://xposedornot.com",
    }


@router.get("/email/checks")
def list_saved_checks(db: DB, citizen: Citizen, limit: int = 20):
    rows = db.scalars(
        select(ExposureCheck)
        .where(ExposureCheck.citizen_id == citizen.id)
        .order_by(ExposureCheck.checked_at.desc())
        .limit(min(limit, 50))
    ).all()
    return {"items": [{"id": row.id, "breach_count": row.breach_count, "checked_at": row.checked_at} for row in rows]}


@router.get("/email/monitoring")
def list_monitoring(db: DB, citizen: Citizen):
    rows = db.scalars(select(MonitoredEmail).where(MonitoredEmail.citizen_id == citizen.id)).all()
    return {
        "items": [
            {
                "id": row.id,
                "email": decrypt_exposure(row.email_encrypted),
                "status": row.status,
                "last_checked_at": row.last_checked_at,
                "next_check_at": row.next_check_at,
                "check_frequency_minutes": row.check_frequency_minutes,
            }
            for row in rows
        ],
        "monitoring_authorized": _email_monitoring_authorized(),
    }


@router.post("/email/monitoring", status_code=201)
def enable_monitoring(payload: EmailCheckIn, db: DB, citizen: Citizen):
    if not payload.confirmed_authorized:
        raise HTTPException(400, "Confirm ownership before enabling monitoring")
    try:
        row = enable_email_monitoring(db, citizen, payload.email)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(400, str(exc))
    authorized = _email_monitoring_authorized()
    return {
        "id": row.id,
        "status": row.status,
        "monitoring_authorized": authorized,
        "warning": None if authorized else (
            "Continuous monitoring is not yet authorized for this deployment. "
            "Your subscription is saved but checks will not run automatically "
            "until an authorized provider plan is configured."
        ),
    }


def _owned_monitored_email(db, citizen: CitizenUser, monitor_id: str) -> MonitoredEmail:
    row = db.get(MonitoredEmail, monitor_id)
    if not row or row.citizen_id != citizen.id:
        raise HTTPException(404, "Monitoring subscription not found")
    return row


@router.put("/email/monitoring/{monitor_id}")
def update_monitoring(monitor_id: str, payload: MonitoringStatusIn, db: DB, citizen: Citizen):
    row = _owned_monitored_email(db, citizen, monitor_id)
    try:
        row = set_monitoring_status(db, citizen, row, payload.status)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(400, str(exc))
    return {"id": row.id, "status": row.status}


@router.post("/email/monitoring/{monitor_id}/delete", status_code=204)
def delete_monitoring(monitor_id: str, db: DB, citizen: Citizen):
    row = _owned_monitored_email(db, citizen, monitor_id)
    delete_monitored_email(db, citizen, row)


@router.get("/alerts")
def list_alerts(db: DB, citizen: Citizen, limit: int = 20):
    rows = db.scalars(
        select(ExposureAlert)
        .where(ExposureAlert.citizen_id == citizen.id)
        .order_by(ExposureAlert.created_at.desc())
        .limit(min(limit, 50))
    ).all()
    return {
        "items": [
            {"id": row.id, "text": row.text, "created_at": row.created_at, "read": row.read_at is not None}
            for row in rows
        ]
    }


def _domain_view(row: MonitoredDomain) -> dict:
    return {
        "id": row.id,
        "domain": row.domain,
        "status": row.status,
        "monitoring_enabled": row.monitoring_enabled,
        "verified_at": row.verified_at,
        "last_checked_at": row.last_checked_at,
        "next_check_at": row.next_check_at,
    }


@router.get("/domains")
def list_domains(db: DB, citizen: Citizen):
    rows = db.scalars(select(MonitoredDomain).where(MonitoredDomain.citizen_id == citizen.id)).all()
    return {"items": [_domain_view(row) for row in rows]}


@router.post("/domains", status_code=201)
def create_domain(payload: DomainIn, db: DB, citizen: Citizen):
    try:
        row, token = register_domain(db, citizen.id, payload.domain)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    except PermissionError as exc:
        raise HTTPException(409, str(exc))
    return {
        **_domain_view(row),
        "verification_token": token,
        "verification_host": "@",
        "verification_record_type": "TXT",
        "verification_record_value": f"ovijoghub-verification={token}",
        "warning": "This token is shown only once. Add it to your domain's DNS before verifying.",
    }


def _owned_domain(db, citizen: CitizenUser, domain_id: str) -> MonitoredDomain:
    row = db.get(MonitoredDomain, domain_id)
    if not row or row.citizen_id != citizen.id:
        raise HTTPException(404, "Domain not found")
    return row


@router.post("/domains/{domain_id}/regenerate-token")
def regenerate_domain_token(domain_id: str, db: DB, citizen: Citizen):
    row = _owned_domain(db, citizen, domain_id)
    try:
        token = regenerate_token(db, row, citizen.id)
    except PermissionError as exc:
        raise HTTPException(404, str(exc))
    return {
        "verification_token": token,
        "verification_record_value": f"ovijoghub-verification={token}",
        "warning": "This token is shown only once.",
    }


@router.post("/domains/{domain_id}/verify")
def verify_domain_ownership(domain_id: str, db: DB, citizen: Citizen):
    row = _owned_domain(db, citizen, domain_id)
    try:
        verified = verify_domain(db, row, citizen.id)
    except (ValueError, PermissionError) as exc:
        raise HTTPException(400, str(exc))
    return {**_domain_view(row), "verified": verified}


@router.get("/domains/{domain_id}")
def domain_dashboard(domain_id: str, db: DB, citizen: Citizen):
    from app.services.xposedornot import domain_monitoring_available

    row = _owned_domain(db, citizen, domain_id)
    if row.status != "verified":
        raise HTTPException(403, "Verify domain ownership before viewing its dashboard")
    return {
        **_domain_view(row),
        "provider_authorized": domain_monitoring_available(),
        "note": (
            "Domain breach monitoring requires an authorized XposedOrNot domain "
            "plan and API key, which is not configured in this deployment. "
            "Ownership verification is complete; exposure data is unavailable "
            "until an administrator configures an authorized provider key."
        ),
    }
