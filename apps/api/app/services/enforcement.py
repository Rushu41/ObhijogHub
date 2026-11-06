"""Reviewer-confirmed false-report findings and rolling suspension threshold."""

from datetime import timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import (
    Case,
    CitizenSession,
    CitizenUser,
    FalseReportFinding,
    StaffUser,
)
from app.services.audit import append_audit

FALSE_REPORT_THRESHOLD = 5
FALSE_REPORT_WINDOW_DAYS = 30


def record_false_report(
    db: Session, case: Case, reviewer: StaffUser, reason: str
) -> tuple[FalseReportFinding, int, bool]:
    if not case.citizen_id:
        raise ValueError("This report is not linked to a registered citizen")
    if len(reason.strip()) < 20:
        raise ValueError("Provide at least 20 characters of review evidence")
    if db.scalar(select(FalseReportFinding.id).where(FalseReportFinding.case_id == case.id)):
        raise ValueError("A false-report finding already exists for this case")
    citizen = db.get(CitizenUser, case.citizen_id)
    if not citizen:
        raise ValueError("Citizen account not found")
    finding = FalseReportFinding(
        case_id=case.id,
        citizen_id=citizen.id,
        reviewer_id=reviewer.id,
        reason=reason.strip(),
    )
    db.add(finding)
    db.flush()
    since = utcnow() - timedelta(days=FALSE_REPORT_WINDOW_DAYS)
    count = (
        db.scalar(
            select(func.count(FalseReportFinding.id)).where(
                FalseReportFinding.citizen_id == citizen.id,
                FalseReportFinding.created_at >= since,
            )
        )
        or 0
    )
    suspended = count >= FALSE_REPORT_THRESHOLD
    if suspended and citizen.active:
        citizen.active = False
        citizen.banned_at = utcnow()
        citizen.ban_reason = (
            f"{FALSE_REPORT_THRESHOLD} reviewer-confirmed false reports within "
            f"{FALSE_REPORT_WINDOW_DAYS} days"
        )
        citizen.legal_review_flag = True
        db.execute(
            update(CitizenSession)
            .where(CitizenSession.citizen_id == citizen.id, CitizenSession.revoked_at.is_(None))
            .values(revoked_at=utcnow())
        )
        append_audit(db, "citizen.suspended_false_reports", citizen.id, reviewer.id)
    append_audit(db, "case.false_report_confirmed", case.id, reviewer.id)
    db.commit()
    return finding, count, suspended
