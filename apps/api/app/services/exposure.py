"""Citizen data exposure checks: email breach search and monitoring business logic.

Privacy rules (see AGENTS.md and the module brief):
- Raw emails are never logged. Only an HMAC fingerprint is used for lookups.
- A one-time check is not persisted unless the citizen explicitly opts in.
- Monitoring requires explicit, separately recorded consent.
- Audit entries never include the email address itself.
"""

import json
import re

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import encrypt_exposure, exposure_lookup, utcnow
from app.models import (
    CitizenUser,
    ExposureAlert,
    ExposureCheck,
    ExposureEvent,
    MonitoredEmail,
)
from app.services.audit import append_audit
from app.services.exposure_rate_limit import RateLimitExceeded, reserve_request
from app.services.xposedornot import (
    EmailCheckResult,
    ProviderRateLimited,
    ProviderUnavailable,
    check_email,
)

EMAIL_PATTERN = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")
MAX_FREQUENCY_MINUTES = 7 * 24 * 60
MIN_FREQUENCY_MINUTES = 24 * 60


def normalize_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 320 or not EMAIL_PATTERN.fullmatch(email):
        raise ValueError("Enter a valid email address")
    return email


def result_to_summary(result: EmailCheckResult) -> dict:
    """The small, safe shape returned to the citizen and optionally stored.

    Never includes a password value; only the category name supplied by the
    provider (for example "Passwords") is kept.
    """
    return {
        "breach_count": result.breach_count,
        "breaches": [
            {
                "name": breach.name,
                "exposed_categories": list(breach.exposed_categories),
                "breach_date": breach.breach_date,
                "verified": breach.verified,
                "reference_url": breach.reference_url,
            }
            for breach in result.breaches
        ],
        "exposed_fields": list(result.raw_exposed_fields),
    }


def run_email_check(db: Session, citizen: CitizenUser, email: str, *, save: bool) -> dict:
    """Perform one rate-limited email breach check through the backend only."""
    from app.core.config import settings

    normalized = normalize_email(email)
    config = settings()
    try:
        reserve_request(
            db, "xposedornot", "check-email",
            per_second_limit=config.xon_email_per_second_limit,
            hourly_limit=config.xon_email_hourly_limit,
            daily_limit=config.xon_email_daily_limit,
        )
    except RateLimitExceeded:
        append_audit(db, "exposure.email_check_rate_limited", citizen.id, citizen.id)
        raise
    try:
        result = check_email(normalized)
    except ProviderRateLimited:
        append_audit(db, "exposure.email_check_provider_rate_limited", citizen.id, citizen.id)
        raise
    except ProviderUnavailable:
        append_audit(db, "exposure.email_check_failed", citizen.id, citizen.id)
        raise
    summary = result_to_summary(result)
    if save:
        row = ExposureCheck(
            citizen_id=citizen.id,
            email_hmac=exposure_lookup(normalized),
            email_encrypted=encrypt_exposure(normalized),
            breach_count=result.breach_count,
            result_summary_encrypted=encrypt_exposure(json.dumps(summary)),
        )
        db.add(row)
    append_audit(db, "exposure.email_checked", citizen.id, citizen.id)
    db.commit()
    return summary


def enable_email_monitoring(db: Session, citizen: CitizenUser, email: str) -> MonitoredEmail:
    """Enable monitoring for the citizen's own, already-authenticated account email.

    The repository has no outbound email-sending integration, so ownership of
    a monitored address is proven by matching the authenticated citizen's own
    account email rather than a confirmation link sent to an arbitrary address.
    """
    normalized = normalize_email(email)
    if normalized != citizen.email:
        raise PermissionError("You can only enable monitoring for your own account email")
    fingerprint = exposure_lookup(normalized)
    row = db.scalar(
        select(MonitoredEmail).where(
            MonitoredEmail.citizen_id == citizen.id, MonitoredEmail.email_hmac == fingerprint
        )
    )
    if row:
        row.status = "active"
    else:
        row = MonitoredEmail(
            citizen_id=citizen.id,
            email_encrypted=encrypt_exposure(normalized),
            email_hmac=fingerprint,
            status="active",
            next_check_at=utcnow(),
        )
        db.add(row)
    append_audit(db, "exposure.monitoring_enabled", citizen.id, citizen.id)
    db.commit()
    return row


def set_monitoring_status(db: Session, citizen: CitizenUser, row: MonitoredEmail, status: str) -> MonitoredEmail:
    if row.citizen_id != citizen.id:
        raise PermissionError("Monitoring subscription not found")
    if status not in ("active", "paused", "disabled"):
        raise ValueError("Invalid monitoring status")
    row.status = status
    append_audit(db, f"exposure.monitoring_{status}", citizen.id, citizen.id)
    db.commit()
    return row


def delete_monitored_email(db: Session, citizen: CitizenUser, row: MonitoredEmail) -> None:
    """Stop monitoring and delete the stored email and its events/alerts."""
    if row.citizen_id != citizen.id:
        raise PermissionError("Monitoring subscription not found")
    for event in db.scalars(select(ExposureEvent).where(ExposureEvent.monitored_email_id == row.id)):
        db.query(ExposureAlert).filter(ExposureAlert.exposure_event_id == event.id).delete()
        db.delete(event)
    append_audit(db, "exposure.monitoring_deleted", citizen.id, citizen.id)
    db.delete(row)
    db.commit()
