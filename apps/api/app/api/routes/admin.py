from datetime import datetime
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import func, select

from app.api.deps import DB, require_role
from app.core.config import settings
from app.core.security import utcnow
from app.models import (
    AbuseCategory,
    AuditLog,
    Case,
    LegalRule,
    ReviewResponseTarget,
    ReviewResponseTargetChange,
    SeverityRule,
    StaffUnit,
    StaffUser,
    SupportEntry,
)
from app.services.audit import append_audit
from app.services.drafts import latest_draft
from app.services.review_response import SEVERITIES, run_escalation_sweep
from app.services.severity import CRITICAL, VALID_SIGNALS
from app.services.workflow import add_event

router = APIRouter(prefix="/admin", tags=["administration"])
Admin = Annotated[StaffUser, Depends(require_role("administrator"))]


class UnitIn(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    pilot_enabled: bool = False


class RouteIn(BaseModel):
    unit_id: str
    reason: str = Field(min_length=5, max_length=500)


class SupportIn(BaseModel):
    name_en: str = Field(min_length=3, max_length=150)
    name_bn: str = Field(min_length=3, max_length=150)
    phone: str | None = Field(default=None, max_length=40)
    url: str | None = Field(default=None, max_length=2000)
    source_url: str = Field(min_length=8, max_length=2000)
    last_verified_at: datetime
    active: bool = True


class SeverityRuleIn(BaseModel):
    severity: Literal["Low", "Medium", "High", "Critical"]
    active: bool = True


class LegalRuleIn(BaseModel):
    category_id: str
    title_en: str = Field(min_length=3, max_length=200)
    title_bn: str = Field(min_length=3, max_length=200)
    source_url: str = Field(min_length=8, max_length=2000)
    effective_from: datetime
    review_date: datetime
    legal_reviewer_signoff: str = Field(min_length=3, max_length=200)


class CategoryIn(BaseModel):
    name_en: str = Field(min_length=3, max_length=120)
    name_bn: str = Field(min_length=3, max_length=120)
    active: bool = True


class ResponseTargetIn(BaseModel):
    minutes: int = Field(ge=15, le=10080)
    reason: str = Field(min_length=10, max_length=500)


@router.get("/review-response-targets")
def review_response_targets(db: DB, admin: Admin):
    configured = {row.severity: row for row in db.scalars(select(ReviewResponseTarget))}
    return {
        "items": [
            {"severity": severity, "minutes": configured[severity].minutes if severity in configured else None}
            for severity in SEVERITIES
        ],
        "note": "Unconfigured severities have no review deadline. Changes apply to pending reports.",
    }


@router.put("/review-response-targets/{severity}")
def review_response_target_update(severity: str, payload: ResponseTargetIn, db: DB, admin: Admin):
    if severity not in SEVERITIES:
        raise HTTPException(404, "Unknown severity")
    if len(payload.reason.strip()) < 10:
        raise HTTPException(400, "A meaningful change reason is required")
    row = db.get(ReviewResponseTarget, severity)
    previous = row.minutes if row else None
    if previous == payload.minutes:
        return {"severity": severity, "minutes": payload.minutes}
    if row is None:
        row = ReviewResponseTarget(severity=severity, minutes=payload.minutes, updated_by_staff_id=admin.id)
        db.add(row)
    else:
        row.minutes = payload.minutes
        row.updated_by_staff_id = admin.id
        row.updated_at = utcnow()
    db.add(ReviewResponseTargetChange(
        severity=severity, previous_minutes=previous, new_minutes=payload.minutes,
        reason=payload.reason.strip(), changed_by_staff_id=admin.id,
    ))
    append_audit(db, "review_response_target.updated", severity, admin.id)
    db.commit()
    return {"severity": severity, "minutes": payload.minutes}


@router.post("/review-escalations/run")
def review_escalations_run(db: DB, admin: Admin):
    return run_escalation_sweep(db, admin)


@router.post("/units", status_code=201)
def unit_create(payload: UnitIn, db: DB, admin: Admin):
    row = StaffUnit(name=payload.name, pilot_enabled=payload.pilot_enabled)
    db.add(row)
    db.flush()
    append_audit(db, "staff_unit.created", row.id, admin.id)
    db.commit()
    return {"id": row.id, "name": row.name, "pilot_enabled": row.pilot_enabled}


@router.get("/units")
def units(
    db: DB,
    admin: Admin,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    rows = db.scalars(select(StaffUnit).order_by(StaffUnit.name).limit(limit).offset(offset)).all()
    return {
        "items": [
            {"id": row.id, "name": row.name, "pilot_enabled": row.pilot_enabled} for row in rows
        ]
    }


@router.post("/cases/{case_id}/route")
def route_case(case_id: str, payload: RouteIn, db: DB, admin: Admin):
    if not settings().police_pilot_enabled:
        raise HTTPException(503, "Police pilot is disabled")
    row = db.get(Case, case_id)
    unit = db.get(StaffUnit, payload.unit_id)
    if not row or not unit or not unit.pilot_enabled:
        raise HTTPException(400, "Case or pilot unit is unavailable")
    draft = latest_draft(db, row.id)
    if row.privacy_level < 2 or row.status != "Draft ready" or not draft or not draft.approved_at:
        raise HTTPException(400, "Verified identity and victim-approved draft are required")
    row.routed_unit_id = unit.id
    add_event(db, row, "Sent to unit", admin.role, admin.id, payload.reason)
    db.commit()
    return {
        "status": row.status,
        "unit_id": unit.id,
        "notice": "Internal pilot queue only; no external police submission occurred",
    }


@router.get("/audit")
def audit(
    db: DB,
    admin: Admin,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    rows = db.scalars(
        select(AuditLog).order_by(AuditLog.id.desc()).limit(limit).offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": row.id,
                "action": row.action,
                "actor_id": row.actor_id,
                "entity_id": row.entity_id,
                "at": row.created_at,
                "entry_hash": row.entry_hash,
            }
            for row in rows
        ]
    }


@router.put("/support/{code}")
def support_upsert(code: str, payload: SupportIn, db: DB, admin: Admin):
    if not payload.source_url.startswith("https://"):
        raise HTTPException(400, "A HTTPS source is required")
    row = db.scalar(select(SupportEntry).where(SupportEntry.code == code))
    if row is None:
        row = SupportEntry(code=code, **payload.model_dump())
        db.add(row)
    else:
        for key, value in payload.model_dump().items():
            setattr(row, key, value)
    db.flush()
    append_audit(db, "support.updated", row.id, admin.id)
    db.commit()
    return {"id": row.id, "code": row.code}


@router.put("/severity-rules/{signal}")
def severity_upsert(signal: str, payload: SeverityRuleIn, db: DB, admin: Admin):
    if signal not in VALID_SIGNALS:
        raise HTTPException(400, "Unknown safety signal")
    if signal in CRITICAL and (payload.severity != "Critical" or not payload.active):
        raise HTTPException(400, "Core Critical safety rules cannot be lowered")
    row = db.scalar(select(SeverityRule).where(SeverityRule.signal == signal))
    if row is None:
        row = SeverityRule(signal=signal, severity=payload.severity, active=payload.active)
        db.add(row)
    else:
        row.severity = payload.severity
        row.active = payload.active
        row.version += 1
    db.flush()
    append_audit(db, "severity_rule.updated", row.id, admin.id)
    db.commit()
    return {"id": row.id, "version": row.version}


@router.post("/legal-rules", status_code=201)
def legal_rule_create(payload: LegalRuleIn, db: DB, admin: Admin):
    if db.get(AbuseCategory, payload.category_id) is None:
        raise HTTPException(400, "Category not found")
    if not payload.source_url.startswith("https://"):
        raise HTTPException(400, "A HTTPS source is required")
    version = (
        db.scalar(
            select(func.max(LegalRule.version)).where(LegalRule.category_id == payload.category_id)
        )
        or 0
    ) + 1
    row = LegalRule(**payload.model_dump(), version=version)
    db.add(row)
    db.flush()
    append_audit(db, "legal_rule.created", row.id, admin.id)
    db.commit()
    return {"id": row.id, "version": row.version}


@router.put("/categories/{slug}")
def category_upsert(slug: str, payload: CategoryIn, db: DB, admin: Admin):
    row = db.scalar(select(AbuseCategory).where(AbuseCategory.slug == slug))
    if row is None:
        raise HTTPException(400, "New taxonomy labels require product-owner confirmation")
    row.name_en, row.name_bn, row.active = payload.name_en, payload.name_bn, payload.active
    append_audit(db, "category.updated", row.id, admin.id)
    db.commit()
    return {"id": row.id, "slug": row.slug}


@router.post("/exposure-monitoring/run")
def run_exposure_monitoring(db: DB, admin: Admin):
    """Run one exposure-monitoring sweep. No-op unless continuous monitoring is authorized."""
    from app.services.exposure_monitoring import run_email_monitoring_sweep

    run = run_email_monitoring_sweep(db, admin.id)
    return {
        "status": run.status,
        "checked_count": run.checked_count,
        "new_events_count": run.new_events_count,
        "error_message": run.error_message,
    }


@router.get("/analytics")
def analytics(db: DB, admin: Admin):
    by_status = db.execute(select(Case.status, func.count()).group_by(Case.status)).all()
    by_severity = db.execute(select(Case.severity, func.count()).group_by(Case.severity)).all()
    return {
        "status": dict(by_status),
        "severity": dict(by_severity),
        "note": "Aggregate counts only; suppress small cells before public disclosure",
    }
