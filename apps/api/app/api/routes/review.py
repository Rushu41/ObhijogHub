from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import and_, false, func, not_, or_, select
from sqlalchemy import case as sql_case

from app.api.deps import DB, require_role
from app.core.security import utcnow
from app.models import (
    AbuseCategory,
    AbusePrediction,
    Case,
    CaseMessage,
    CaseNote,
    Evidence,
    FalseReportAppeal,
    FalseReportFinding,
    ReviewDecision,
    ReviewEscalation,
    ReviewResponseTarget,
    StaffUser,
    WitnessInvite,
)
from app.services.analysis import MLUnavailable, analyze_case, ml_status, review_prediction
from app.services.audit import append_audit
from app.services.drafts import generate_draft
from app.services.enforcement import (
    appeal_detail,
    appeal_summary,
    decide_appeal,
    record_false_report,
)
from app.services.evidence import forensic_error_map, forensic_report, read_staff_derivative
from app.services.forensics import FORENSIC_TYPES
from app.services.review_response import aware, queue_clock
from app.services.witnesses import statement_view
from app.services.workflow import add_note, review_case, send_message

router = APIRouter(prefix="/review", tags=["review"])
Reviewer = Annotated[StaffUser, Depends(require_role("reviewer", "administrator"))]


class DecisionIn(BaseModel):
    category_slug: str | None = None
    severity: str
    reason: str = Field(min_length=5, max_length=500)


class TextIn(BaseModel):
    body: str = Field(min_length=1, max_length=3000)


class PredictionReviewIn(BaseModel):
    state: Literal["confirmed", "dismissed"]


class AppealDecisionIn(BaseModel):
    outcome: Literal["upheld", "overturned"]
    reason: str = Field(min_length=20, max_length=800)


class FalseReportIn(BaseModel):
    reason: str = Field(min_length=20, max_length=800)
    confirmed: bool


def get_case(db, case_id: str) -> Case:
    row = db.get(Case, case_id)
    if not row:
        raise HTTPException(404, "Case not found")
    return row


@router.get("/queue")
def queue(
    db: DB,
    user: Reviewer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    q: Annotated[str | None, Query(max_length=80)] = None,
    severity: Literal["Critical", "High", "Medium", "Low"] | None = None,
    status: Literal["Submitted", "Reviewed"] | None = None,
    overdue: bool | None = None,
):
    severity_rank = sql_case(
        (Case.severity == "Critical", 0),
        (Case.severity == "High", 1),
        (Case.severity == "Medium", 2),
        else_=3,
    )
    targets = {row.severity: row for row in db.scalars(select(ReviewResponseTarget))}
    query = select(Case).where(Case.status.in_(["Submitted", "Reviewed"]))
    if status:
        query = query.where(Case.status == status)
    if severity:
        query = query.where(Case.severity == severity)
    term = (q or "").strip()
    if term:
        pattern = "%" + term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"
        query = query.where(
            or_(
                Case.title.ilike(pattern, escape="\\"),
                Case.complaint_id.ilike(pattern, escape="\\"),
            )
        )
    if overdue is not None:
        now = utcnow()
        due_now = [
            and_(Case.severity == name, Case.review_clock_started_at <= now - timedelta(minutes=target.minutes))
            for name, target in targets.items()
        ]
        overdue_clause = and_(Case.status == "Submitted", or_(*due_now)) if due_now else false()
        query = query.where(overdue_clause if overdue else not_(overdue_clause))
    rows = db.scalars(
        query.order_by(severity_rank, Case.created_at).limit(limit).offset(offset)
    ).all()
    total = db.scalar(select(func.count()).select_from(query.subquery()))
    escalations = {}
    if rows:
        for record in db.scalars(select(ReviewEscalation).where(ReviewEscalation.case_id.in_([row.id for row in rows]))):
            escalations[(record.case_id, aware(record.review_clock_started_at))] = record
    return {
        "total": total,
        "items": [
            {
                "id": row.id,
                "complaint_id": row.complaint_id,
                "title": row.title,
                "severity": row.severity,
                "status": row.status,
                "created_at": row.created_at,
                **queue_clock(
                    row,
                    targets.get(row.severity),
                    escalations.get((row.id, aware(row.review_clock_started_at))) if row.status == "Submitted" else None,
                ),
            }
            for row in rows
        ],
    }


@router.get("/cases/{case_id}")
def detail(case_id: str, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    target = db.get(ReviewResponseTarget, row.severity)
    escalation = db.scalar(select(ReviewEscalation).where(
        ReviewEscalation.case_id == row.id,
        ReviewEscalation.review_clock_started_at == row.review_clock_started_at,
    )) if row.status == "Submitted" else None
    decisions = db.scalars(
        select(ReviewDecision)
        .where(ReviewDecision.case_id == row.id)
        .order_by(ReviewDecision.created_at)
    ).all()
    return {
        "id": row.id,
        "complaint_id": row.complaint_id,
        "title": row.title,
        "description": row.description,
        "severity": row.severity,
        "status": row.status,
        **queue_clock(row, target, escalation),
        "targeted_person": row.targeted_person,
        "safety_signals": row.safety_signals,
        "privacy_level": row.privacy_level,
        "citizen_linked": row.citizen_id is not None,
        "false_report_recorded": db.scalar(
            select(FalseReportFinding.id).where(FalseReportFinding.case_id == row.id)
        )
        is not None,
        "decisions": [
            {
                "severity": item.severity,
                "reason": item.reason,
                "category_id": item.category_id,
                "at": item.created_at,
            }
            for item in decisions
        ],
    }


@router.post("/cases/{case_id}/false-report")
def false_report(case_id: str, payload: FalseReportIn, db: DB, user: Reviewer):
    if not payload.confirmed:
        raise HTTPException(400, "Explicit confirmation is required")
    row = get_case(db, case_id)
    try:
        finding, count, suspended = record_false_report(db, row, user, payload.reason)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "finding_id": finding.id,
        "findings_in_30_days": count,
        "account_suspended": suspended,
        "legal_review_flagged": suspended,
        "warning": "This is a platform action, not a criminal finding or police submission.",
    }


@router.get("/appeals")
def appeals(
    db: DB,
    user: Reviewer,
    status: Annotated[Literal["pending", "upheld", "overturned"], Query()] = "pending",
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    rows = db.scalars(
        select(FalseReportAppeal)
        .where(FalseReportAppeal.status == status)
        .order_by(FalseReportAppeal.submitted_at)
        .offset(offset)
        .limit(limit)
    ).all()
    return {"items": [appeal_summary(db, row) for row in rows]}


def get_appeal(db, appeal_id: str) -> FalseReportAppeal:
    row = db.get(FalseReportAppeal, appeal_id)
    if not row:
        raise HTTPException(404, "Appeal not found")
    return row


@router.get("/appeals/{appeal_id}")
def appeal(appeal_id: str, db: DB, user: Reviewer):
    row = get_appeal(db, appeal_id)
    append_audit(db, "false_report.appeal_viewed", row.id, user.id)
    db.commit()
    return appeal_detail(db, row)


@router.post("/appeals/{appeal_id}/decision")
def appeal_decision(appeal_id: str, payload: AppealDecisionIn, db: DB, user: Reviewer):
    row = get_appeal(db, appeal_id)
    try:
        decided, count, reinstated = decide_appeal(
            db, row, user, payload.outcome, payload.reason
        )
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except LookupError as exc:
        raise HTTPException(404, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "status": decided.status,
        "findings_in_30_days": count,
        "account_reinstated": reinstated,
    }


@router.get("/cases/{case_id}/witnesses")
def witnesses(case_id: str, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    items = db.scalars(
        select(WitnessInvite)
        .where(WitnessInvite.case_id == row.id)
        .order_by(WitnessInvite.created_at)
        .limit(20)
    ).all()
    return {"items": [statement_view(item) for item in items]}


@router.post("/cases/{case_id}/decision")
def decision(case_id: str, payload: DecisionIn, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    try:
        item = review_case(db, row, user, payload.severity, payload.category_slug, payload.reason)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"decision_id": item.id, "status": row.status, "severity": row.severity}


@router.post("/cases/{case_id}/notes", status_code=201)
def note(case_id: str, payload: TextIn, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    item = add_note(db, row, user, payload.body)
    return {"id": item.id, "created_at": item.created_at}


@router.get("/cases/{case_id}/notes")
def notes(
    case_id: str,
    db: DB,
    user: Reviewer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    row = get_case(db, case_id)
    items = db.scalars(
        select(CaseNote)
        .where(CaseNote.case_id == row.id)
        .order_by(CaseNote.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {"items": [{"id": item.id, "body": item.body, "at": item.created_at} for item in items]}


@router.post("/cases/{case_id}/messages", status_code=201)
def staff_message(case_id: str, payload: TextIn, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    item = send_message(db, row, user.role, user.id, payload.body)
    return {"id": item.id, "at": item.created_at}


@router.get("/cases/{case_id}/messages")
def staff_messages(
    case_id: str,
    db: DB,
    user: Reviewer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    row = get_case(db, case_id)
    items = db.scalars(
        select(CaseMessage)
        .where(CaseMessage.case_id == row.id)
        .order_by(CaseMessage.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": item.id,
                "sender_role": item.sender_role,
                "body": item.body,
                "at": item.created_at,
            }
            for item in items
        ]
    }


@router.get("/categories")
def categories(db: DB, user: Reviewer):
    items = db.scalars(
        select(AbuseCategory).where(AbuseCategory.active.is_(True)).order_by(AbuseCategory.slug)
    ).all()
    return {
        "items": [
            {"slug": item.slug, "name_en": item.name_en, "name_bn": item.name_bn} for item in items
        ]
    }


@router.post("/cases/{case_id}/draft")
def draft(case_id: str, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    try:
        item = generate_draft(db, row, user)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"version": item.version, "status": row.status}


@router.post("/cases/{case_id}/analyze")
def analyze(case_id: str, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    try:
        predictions = analyze_case(db, row, user)
    except MLUnavailable as exc:
        raise HTTPException(503, str(exc))
    return {
        "items": [
            {
                "id": item.id,
                "label": item.label,
                "confidence": item.confidence,
                "provider": item.provider,
                "model_version": item.model_version,
                "review_state": item.review_state,
            }
            for item in predictions
        ],
        "warning": "Development heuristics only; human review required",
    }


@router.get("/ml/status")
def ml_service_status(user: Reviewer):
    return ml_status()


@router.post("/cases/{case_id}/predictions/{prediction_id}/review")
def review_suggestion(
    case_id: str, prediction_id: str, payload: PredictionReviewIn, db: DB, user: Reviewer
):
    row = get_case(db, case_id)
    try:
        item = review_prediction(db, row, prediction_id, user, payload.state)
    except LookupError as exc:
        raise HTTPException(404, str(exc))
    return {
        "id": item.id,
        "label": item.label,
        "model_version": item.model_version,
        "review_state": item.review_state,
        "case_status": row.status,
        "note": "Recorded as reviewer feedback only; the case decision is unchanged.",
    }


@router.get("/cases/{case_id}/predictions")
def predictions(
    case_id: str,
    db: DB,
    user: Reviewer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    row = get_case(db, case_id)
    items = db.scalars(
        select(AbusePrediction)
        .where(AbusePrediction.case_id == row.id)
        .order_by(AbusePrediction.analyzed_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": item.id,
                "label": item.label,
                "confidence": item.confidence,
                "provider": item.provider,
                "model_version": item.model_version,
                "analyzed_at": item.analyzed_at,
                "evidence_reference": item.evidence_reference,
                "review_state": item.review_state,
            }
            for item in items
        ]
    }


@router.get("/cases/{case_id}/evidence")
def evidence_list(
    case_id: str,
    db: DB,
    user: Reviewer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    row = get_case(db, case_id)
    items = db.scalars(
        select(Evidence)
        .where(Evidence.case_id == row.id)
        .order_by(Evidence.local_sealed_at)
        .limit(limit)
        .offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": item.id,
                "filename": item.original_filename,
                "sha256": item.sha256,
                "uploader_role": item.uploader_role,
                "derivative_available": bool(item.derivative_storage_key),
                "forensics_available": item.media_type in FORENSIC_TYPES,
                "integrity_failed": item.integrity_failed,
            }
            for item in items
        ]
    }


@router.post("/cases/{case_id}/evidence/{evidence_id}/reveal")
def reveal(case_id: str, evidence_id: str, db: DB, user: Reviewer):
    row = get_case(db, case_id)
    item = db.get(Evidence, evidence_id)
    if not item or item.case_id != row.id:
        raise HTTPException(404, "Evidence not found")
    try:
        derivative = read_staff_derivative(db, item, user.id)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    return Response(
        derivative,
        media_type="image/png",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


def case_evidence(db, case_id: str, evidence_id: str) -> Evidence:
    row = get_case(db, case_id)
    item = db.get(Evidence, evidence_id)
    if not item or item.case_id != row.id:
        raise HTTPException(404, "Evidence not found")
    return item

@router.get("/cases/{case_id}/evidence/{evidence_id}/forensics")
def evidence_forensics(case_id: str, evidence_id: str, db: DB, user: Reviewer):
    """Signs of manipulation with reasons. No pixels are returned, and each run is audited."""
    item = case_evidence(db, case_id, evidence_id)
    try:
        return {"evidence_id": item.id, **forensic_report(db, item, user.id)}
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.post("/cases/{case_id}/evidence/{evidence_id}/forensics/error-map")
def evidence_forensics_map(case_id: str, evidence_id: str, db: DB, user: Reviewer):
    """The error level map shows image content, so it is a deliberate, audited reveal."""
    item = case_evidence(db, case_id, evidence_id)
    try:
        content = forensic_error_map(db, item, user.id)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    return Response(
        content,
        media_type="image/png",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )