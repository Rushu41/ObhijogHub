"""Continuous exposure monitoring: scheduling, deduplication and alerts.

Automated monitoring is kept disabled by default (XON_CONTINUOUS_MONITORING_ENABLED)
until an authorized provider plan exists, per the module brief. This module
implements the full workflow so it can be enabled later without redesign:
a sweep locks a shared advisory key, checks due subscriptions respecting the
provider rate limit, computes a stable dedup key per breach per address, and
creates at most one ExposureEvent (and one ExposureAlert/Notification) for
each genuinely new exposure.

There is no cron/worker process in this repository yet. The sweep is invoked
the same way as the review-escalation sweep: an authorized action (here, an
administrator endpoint) triggers one run. A future scheduler can call the
same function on a timer once monitoring is authorized.
"""

import hashlib
from datetime import timedelta

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decrypt_exposure, utcnow
from app.models import ExposureAlert, ExposureEvent, ExposureMonitoringRun, MonitoredEmail
from app.services.audit import append_audit
from app.services.exposure_rate_limit import RateLimitExceeded, reserve_request
from app.services.xposedornot import ProviderRateLimited, ProviderUnavailable, check_email

MONITORING_ADVISORY_KEY = 1938481


def dedup_key(breach_name: str, breach_date: str | None) -> str:
    raw = f"{breach_name.strip().lower()}|{(breach_date or '').strip().lower()}"
    return hashlib.sha256(raw.encode()).hexdigest()


def run_email_monitoring_sweep(db: Session, triggered_by_staff_id: str | None = None) -> ExposureMonitoringRun:
    """Check every due, active monitored email once and record new exposure events."""
    config = settings()
    run = ExposureMonitoringRun(kind="email", status="skipped", triggered_by_staff_id=triggered_by_staff_id)
    if not config.xon_continuous_monitoring_enabled:
        run.error_message = "Continuous monitoring is not authorized in this deployment"
        db.add(run)
        db.commit()
        return run
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text(f"SELECT pg_advisory_xact_lock({MONITORING_ADVISORY_KEY})"))
    run.status = "running"
    db.add(run)
    db.flush()
    now = utcnow()
    due = db.scalars(
        select(MonitoredEmail).where(
            MonitoredEmail.status == "active",
            MonitoredEmail.next_check_at.is_not(None),
            MonitoredEmail.next_check_at <= now,
        )
    ).all()
    checked = 0
    new_events = 0
    for subscription in due:
        try:
            reserve_request(
                db, "xposedornot", "check-email",
                per_second_limit=config.xon_email_per_second_limit,
                hourly_limit=config.xon_email_hourly_limit,
                daily_limit=config.xon_email_daily_limit,
            )
        except RateLimitExceeded:
            break
        try:
            email = decrypt_exposure(subscription.email_encrypted)
            result = check_email(email)
        except (ProviderUnavailable, ProviderRateLimited):
            continue
        checked += 1
        subscription.last_checked_at = now
        subscription.next_check_at = now + timedelta(minutes=subscription.check_frequency_minutes)
        for breach in result.breaches:
            key = dedup_key(breach.name, breach.breach_date)
            exists = db.scalar(
                select(ExposureEvent.id).where(
                    ExposureEvent.monitored_email_id == subscription.id,
                    ExposureEvent.dedup_key == key,
                )
            )
            if exists:
                continue
            event = ExposureEvent(
                monitored_email_id=subscription.id,
                dedup_key=key,
                source_identifier=breach.name,
                exposed_categories=";".join(breach.exposed_categories)[:500],
            )
            db.add(event)
            db.flush()
            new_events += 1
            text_message = "Your security monitoring has detected a new exposure. Log in to OvijogHub to review the details."
            # ExposureAlert is the in-app notification record for this module; the
            # existing Notification model is case-scoped and does not fit a
            # citizen-level, case-independent alert.
            db.add(ExposureAlert(citizen_id=subscription.citizen_id, exposure_event_id=event.id, text=text_message))
            append_audit(db, "exposure.new_event_detected", subscription.citizen_id, None)
    run.status = "completed"
    run.finished_at = utcnow()
    run.checked_count = checked
    run.new_events_count = new_events
    db.commit()
    return run
