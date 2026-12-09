"""Server-owned reviewer deadlines and manual internal escalation sweep."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import Case, ReviewEscalation, ReviewResponseTarget, StaffUser
from app.services.audit import append_audit

SEVERITIES = ("Critical", "High", "Medium", "Low")


def aware(value: datetime) -> datetime:
    return value.replace(tzinfo=value.tzinfo or UTC).astimezone(UTC)


def due_at(case: Case, target: ReviewResponseTarget | None) -> datetime | None:
    if case.status != "Submitted" or target is None:
        return None
    return aware(case.review_clock_started_at) + timedelta(minutes=target.minutes)


def queue_clock(case: Case, target: ReviewResponseTarget | None, escalation: ReviewEscalation | None) -> dict:
    due = due_at(case, target)
    return {
        "review_due_at": due,
        "review_overdue": bool(due and due <= utcnow()),
        "review_escalated_at": escalation.escalated_at if escalation else None,
    }


def run_escalation_sweep(db: Session, administrator: StaffUser) -> dict:
    # Serialise manual sweeps across API workers. The unique constraint is a second guard.
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1938474)"))
    targets = {row.severity: row for row in db.scalars(select(ReviewResponseTarget))}
    existing = {
        (row.case_id, aware(row.review_clock_started_at))
        for row in db.scalars(select(ReviewEscalation))
    }
    now = utcnow()
    overdue = 0
    created = 0
    for case in db.scalars(select(Case).where(Case.status == "Submitted").order_by(Case.created_at)):
        due = due_at(case, targets.get(case.severity))
        if due is None or due > now:
            continue
        overdue += 1
        key = (case.id, aware(case.review_clock_started_at))
        if key in existing:
            continue
        db.add(
            ReviewEscalation(
                case_id=case.id,
                review_clock_started_at=case.review_clock_started_at,
                due_at=due,
                escalated_at=now,
                triggered_by_staff_id=administrator.id,
            )
        )
        db.flush()
        append_audit(db, "case.review_escalated", case.id, administrator.id)
        existing.add(key)
        created += 1
    db.commit()
    return {"overdue": overdue, "newly_escalated": created}
