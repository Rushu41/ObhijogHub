"""Reviewer-confirmed false-report findings, rolling suspension threshold, and appeals."""

from datetime import timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.core.security import decrypt_identity, encrypt_identity, utcnow
from app.models import (
    Case,
    CitizenSession,
    CitizenUser,
    FalseReportAppeal,
    FalseReportFinding,
    StaffUser,
)
from app.services.audit import append_audit

FALSE_REPORT_THRESHOLD = 5
FALSE_REPORT_WINDOW_DAYS = 30
SUSPENSION_REASON = (
    f"{FALSE_REPORT_THRESHOLD} reviewer-confirmed false reports within "
    f"{FALSE_REPORT_WINDOW_DAYS} days"
)
APPEAL_OUTCOMES = ("upheld", "overturned")


def active_findings_in_window(db: Session, citizen_id: str) -> int:
    """Only active findings count; overturned ones stay on record but never suspend."""
    since = utcnow() - timedelta(days=FALSE_REPORT_WINDOW_DAYS)
    return (
        db.scalar(
            select(func.count(FalseReportFinding.id)).where(
                FalseReportFinding.citizen_id == citizen_id,
                FalseReportFinding.status == "active",
                FalseReportFinding.created_at >= since,
            )
        )
        or 0
    )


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
        status="active",
    )
    db.add(finding)
    db.flush()
    count = active_findings_in_window(db, citizen.id)
    suspended = count >= FALSE_REPORT_THRESHOLD
    if suspended and citizen.active:
        citizen.active = False
        citizen.banned_at = utcnow()
        citizen.ban_reason = SUSPENSION_REASON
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


def finding_for_case(db: Session, case: Case) -> FalseReportFinding | None:
    return db.scalar(select(FalseReportFinding).where(FalseReportFinding.case_id == case.id))


def appeal_for_finding(db: Session, finding: FalseReportFinding) -> FalseReportAppeal | None:
    return db.scalar(select(FalseReportAppeal).where(FalseReportAppeal.finding_id == finding.id))


def submit_appeal(db: Session, case: Case, statement: str) -> FalseReportAppeal:
    """The citizen's own account of why the finding is wrong. Works while suspended."""
    finding = finding_for_case(db, case)
    if not finding or finding.status != "active":
        raise ValueError("There is no active false-report finding on this case to appeal")
    if appeal_for_finding(db, finding):
        raise ValueError("An appeal has already been submitted for this finding")
    text = statement.strip()
    if not 50 <= len(text) <= 3000:
        raise ValueError("The appeal statement must be between 50 and 3000 characters")
    appeal = FalseReportAppeal(
        finding_id=finding.id,
        citizen_id=finding.citizen_id,
        statement_encrypted=encrypt_identity(text),
        status="pending",
    )
    db.add(appeal)
    db.flush()
    append_audit(db, "false_report.appeal_submitted", appeal.id, finding.citizen_id)
    db.commit()
    return appeal


def appeal_status(db: Session, case: Case) -> dict:
    """Citizen view: statuses and dates only, never the reviewer's reasoning or identity."""
    finding = finding_for_case(db, case)
    if not finding:
        return {"finding": None, "appeal": None}
    appeal = appeal_for_finding(db, finding)
    return {
        "finding": {"status": finding.status, "created_at": finding.created_at},
        "appeal": (
            {
                "status": appeal.status,
                "submitted_at": appeal.submitted_at,
                "decided_at": appeal.decided_at,
            }
            if appeal
            else None
        ),
    }


def appeal_summary(db: Session, appeal: FalseReportAppeal) -> dict:
    finding = db.get(FalseReportFinding, appeal.finding_id)
    case = db.get(Case, finding.case_id) if finding else None
    return {
        "id": appeal.id,
        "complaint_id": case.complaint_id if case else None,
        "case_id": case.id if case else None,
        "finding_created_at": finding.created_at if finding else None,
        "finding_status": finding.status if finding else None,
        "status": appeal.status,
        "submitted_at": appeal.submitted_at,
        "decided_at": appeal.decided_at,
    }


def appeal_detail(db: Session, appeal: FalseReportAppeal) -> dict:
    """Reviewer view: includes the decrypted appeal statement and the original finding reason."""
    finding = db.get(FalseReportFinding, appeal.finding_id)
    return {
        **appeal_summary(db, appeal),
        "statement": decrypt_identity(appeal.statement_encrypted),
        "finding_reason": finding.reason if finding else None,
        "decision_reason": appeal.decision_reason,
    }


def decide_appeal(
    db: Session, appeal: FalseReportAppeal, reviewer: StaffUser, outcome: str, reason: str
) -> tuple[FalseReportAppeal, int, bool]:
    if outcome not in APPEAL_OUTCOMES:
        raise ValueError("Unsupported appeal outcome")
    if appeal.status != "pending":
        raise ValueError("This appeal has already been decided")
    text = reason.strip()
    if not 20 <= len(text) <= 800:
        raise ValueError("Provide between 20 and 800 characters explaining the decision")
    finding = db.get(FalseReportFinding, appeal.finding_id)
    if not finding:
        raise LookupError("Finding not found")
    if finding.reviewer_id == reviewer.id:
        raise PermissionError("A different staff member must decide an appeal of your own finding")
    now = utcnow()
    appeal.status = outcome
    appeal.decided_at = now
    appeal.decided_by_staff_id = reviewer.id
    appeal.decision_reason = text
    append_audit(db, f"false_report.appeal_{outcome}", appeal.id, reviewer.id)
    reinstated = False
    if outcome == "overturned":
        finding.status = "overturned"
        finding.overturned_at = now
        finding.overturned_by_staff_id = reviewer.id
        finding.overturn_reason = text
        db.flush()
        append_audit(db, "case.false_report_overturned", finding.case_id, reviewer.id)
        citizen = db.get(CitizenUser, finding.citizen_id)
        count = active_findings_in_window(db, finding.citizen_id)
        if (
            citizen
            and not citizen.active
            and citizen.ban_reason == SUSPENSION_REASON
            and count < FALSE_REPORT_THRESHOLD
        ):
            # Sessions revoked at suspension stay revoked; the citizen simply signs in again.
            citizen.active = True
            citizen.banned_at = None
            citizen.ban_reason = None
            citizen.legal_review_flag = False
            append_audit(db, "citizen.reinstated_after_appeal", citizen.id, reviewer.id)
            reinstated = True
    else:
        count = active_findings_in_window(db, finding.citizen_id)
    db.commit()
    return appeal, count, reinstated
