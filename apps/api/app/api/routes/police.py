from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import case as sql_case
from sqlalchemy import select

from app.api.deps import DB, require_role, require_staff
from app.core.config import settings
from app.core.security import utcnow
from app.models import Case, Evidence, StaffUnit, StaffUser, WitnessInvite
from app.services.consent import disclose
from app.services.evidence import forensic_error_map, forensic_report, read_staff_derivative
from app.services.forensics import FORENSIC_TYPES
from app.services.witnesses import reveal_contact, statement_view
from app.services.workflow import add_event

router = APIRouter(prefix="/police", tags=["police pilot"])
Officer = Annotated[StaffUser, Depends(require_role("officer", "supervisor"))]


def pilot_unit(user: StaffUser, db) -> StaffUnit:
    if not settings().police_pilot_enabled or not user.unit_id:
        raise HTTPException(503, "Police pilot is disabled")
    unit = db.get(StaffUnit, user.unit_id)
    if not unit or not unit.pilot_enabled:
        raise HTTPException(503, "Police pilot unit is not configured")
    return unit


@router.get("/status")
def pilot_status(db: DB, user: Annotated[StaffUser, Depends(require_staff)]):
    """Let any staff UI show the pilot as disabled without treating that as an error."""
    enabled = settings().police_pilot_enabled
    unit = db.get(StaffUnit, user.unit_id) if user.unit_id else None
    return {
        "pilot_enabled": enabled,
        "unit_configured": bool(unit and unit.pilot_enabled),
        "available_to_you": bool(
            enabled and unit and unit.pilot_enabled and user.role in ("officer", "supervisor")
        ),
        "note": (
            "Partner pilot only. Disabled unless configured; no live police integration exists."
        ),
    }


@router.get("/queue")
def queue(
    db: DB,
    user: Officer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    unit = pilot_unit(user, db)
    severity_rank = sql_case(
        (Case.severity == "Critical", 0),
        (Case.severity == "High", 1),
        (Case.severity == "Medium", 2),
        else_=3,
    )
    rows = db.scalars(
        select(Case)
        .where(Case.routed_unit_id == unit.id, Case.status != "Closed")
        .order_by(severity_rank, Case.created_at)
        .limit(limit)
        .offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": row.id,
                "complaint_id": row.complaint_id,
                "severity": row.severity,
                "status": row.status,
            }
            for row in rows
        ]
    }


@router.post("/cases/{case_id}/claim")
def claim(case_id: str, db: DB, user: Officer):
    unit = pilot_unit(user, db)
    row = db.get(Case, case_id)
    if (
        not row
        or row.routed_unit_id != unit.id
        or row.status != "Sent to unit"
        or row.assigned_staff_id
    ):
        raise HTTPException(400, "Case cannot be claimed")
    row.assigned_staff_id = user.id
    add_event(db, row, "Claimed", user.role, user.id, "Case claimed by partner pilot officer")
    db.commit()
    return {"status": row.status}


class ActionIn(BaseModel):
    status: str
    reason: str = Field(min_length=5, max_length=500)


@router.post("/cases/{case_id}/action")
def action(case_id: str, payload: ActionIn, db: DB, user: Officer):
    unit = pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.assigned_staff_id != user.id or row.routed_unit_id != unit.id:
        raise HTTPException(403, "Officer is not assigned")
    allowed = {
        "Claimed": "Investigation started",
        "Investigation started": "Platform request sent",
        "Platform request sent": "Action taken",
        "Action taken": "Closed",
    }
    if allowed.get(row.status) != payload.status:
        raise HTTPException(400, "Invalid status transition")
    add_event(db, row, payload.status, user.role, user.id, payload.reason)
    if payload.status == "Closed":
        row.closed_at = utcnow()
    db.commit()
    return {"status": row.status}


@router.post("/cases/{case_id}/identity")
def identity(case_id: str, db: DB, user: Officer):
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row:
        raise HTTPException(404, "Case not found")
    try:
        return disclose(db, row, user)
    except ValueError as exc:
        raise HTTPException(403, str(exc))


@router.get("/cases/{case_id}/evidence")
def evidence_list(
    case_id: str,
    db: DB,
    user: Officer,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.routed_unit_id != user.unit_id or row.assigned_staff_id != user.id:
        raise HTTPException(403, "Officer is not assigned")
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
            }
            for item in items
        ]
    }


@router.post("/cases/{case_id}/evidence/{evidence_id}/reveal")
def reveal(case_id: str, evidence_id: str, db: DB, user: Officer):
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.routed_unit_id != user.unit_id or row.assigned_staff_id != user.id:
        raise HTTPException(403, "Officer is not assigned")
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


@router.get("/cases/{case_id}/witnesses")
def witnesses(case_id: str, db: DB, user: Officer):
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.routed_unit_id != user.unit_id or row.assigned_staff_id != user.id:
        raise HTTPException(403, "Officer is not assigned")
    items = db.scalars(
        select(WitnessInvite)
        .where(WitnessInvite.case_id == row.id, WitnessInvite.status == "submitted")
        .order_by(WitnessInvite.submitted_at)
        .limit(20)
    ).all()
    return {"items": [statement_view(item) for item in items]}


@router.post("/cases/{case_id}/witnesses/{witness_id}/contact")
def witness_contact(case_id: str, witness_id: str, db: DB, user: Officer):
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.routed_unit_id != user.unit_id or row.assigned_staff_id != user.id:
        raise HTTPException(403, "Officer is not assigned")
    witness = db.get(WitnessInvite, witness_id)
    if not witness or witness.case_id != row.id:
        raise HTTPException(404, "Witness not found")
    try:
        contact = reveal_contact(db, witness, user.id)
    except ValueError as exc:
        raise HTTPException(403, str(exc))
    witness.officer_contacted_at = utcnow()
    db.commit()
    return {"contact": contact, "consent": True}


def assigned_evidence(db, user: StaffUser, case_id: str, evidence_id: str) -> Evidence:
    pilot_unit(user, db)
    row = db.get(Case, case_id)
    if not row or row.routed_unit_id != user.unit_id or row.assigned_staff_id != user.id:
        raise HTTPException(403, "Officer is not assigned")
    item = db.get(Evidence, evidence_id)
    if not item or item.case_id != row.id:
        raise HTTPException(404, "Evidence not found")
    return item


@router.get("/cases/{case_id}/evidence/{evidence_id}/forensics")
def evidence_forensics(case_id: str, evidence_id: str, db: DB, user: Officer):
    """Signs of manipulation with reasons. No pixels are returned, and each run is audited."""
    item = assigned_evidence(db, user, case_id, evidence_id)
    try:
        return {"evidence_id": item.id, **forensic_report(db, item, user.id)}
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.post("/cases/{case_id}/evidence/{evidence_id}/forensics/error-map")
def evidence_forensics_map(case_id: str, evidence_id: str, db: DB, user: Officer):
    """The error level map shows image content, so it is a deliberate, audited reveal."""
    item = assigned_evidence(db, user, case_id, evidence_id)
    try:
        content = forensic_error_map(db, item, user.id)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    return Response(
        content,
        media_type="image/png",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )
