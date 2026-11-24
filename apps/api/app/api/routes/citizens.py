from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, File, Header, HTTPException, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select

from app.api.deps import DB, require_citizen
from app.models import Case, CitizenUser, WitnessInvite
from app.schemas import CaseCreate, CaseCreated
from app.services.cases import create_anonymous
from app.services.citizens import complete_onboarding, login, logout, register
from app.services.nid_ocr import store_pending
from app.services.witnesses import cancel_invite, invite, status_view

router = APIRouter(prefix="/citizens", tags=["citizens"])
Citizen = Annotated[CitizenUser, Depends(require_citizen)]


class Credentials(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    password: str = Field(min_length=12, max_length=200)


class OnboardingIn(BaseModel):
    document_id: str
    confirmed_nid: str = Field(min_length=10, max_length=25)
    full_name: str = Field(min_length=2, max_length=200)
    phone: str = Field(min_length=11, max_length=20)
    date_of_birth: date
    district: str = Field(min_length=2, max_length=120)


class WitnessInviteIn(BaseModel):
    label: str = Field(default="", max_length=200)
    relationship: str = Field(default="", max_length=200)


def session_response(user: CitizenUser, raw: str):
    return {
        "token": raw,
        "expires_in_seconds": 3600,
        "email": user.email,
        "onboarding_required": user.onboarding_completed_at is None,
    }


@router.post("/register", status_code=201)
def citizen_register(payload: Credentials, db: DB):
    try:
        user, raw = register(db, payload.email, payload.password)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return session_response(user, raw)


@router.post("/login")
def citizen_login(payload: Credentials, db: DB):
    try:
        result = login(db, payload.email, payload.password)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    if result is None:
        raise HTTPException(401, "Invalid email or password")
    user, raw = result
    return session_response(user, raw)


@router.post("/logout", status_code=204)
def citizen_logout(
    db: DB,
    user: Citizen,
    authorization: Annotated[str, Header()],
):
    logout(db, authorization[7:])


@router.get("/me")
def citizen_me(user: Citizen):
    return {
        "email": user.email,
        "onboarding_required": user.onboarding_completed_at is None,
        "active": user.active,
    }


@router.post("/onboarding/nid/extract")
async def nid_extract(
    db: DB,
    user: Citizen,
    file: Annotated[UploadFile, File()],
):
    content = await file.read(10 * 1024 * 1024 + 1)
    try:
        row, extraction = store_pending(
            db, user, file.filename or "nid-document", file.content_type or "", content
        )
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(400, str(exc))
    return {
        "document_id": row.id,
        "extracted_nid": extraction.nid,
        "extracted_name": extraction.full_name,
        "extracted_date_of_birth": extraction.date_of_birth,
        "ocr_status": "candidate_found" if any((extraction.nid, extraction.full_name, extraction.date_of_birth)) else "manual_confirmation_required",
        "warning": "Confirm every suggested field against your document. OCR can be wrong.",
    }


@router.post("/onboarding/complete")
def onboarding_complete(payload: OnboardingIn, db: DB, user: Citizen):
    try:
        complete_onboarding(
            db,
            user,
            payload.document_id,
            payload.confirmed_nid,
            payload.full_name,
            payload.phone,
            payload.date_of_birth,
            payload.district,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"onboarding_required": False, "verified": True}


@router.post("/cases", response_model=CaseCreated, status_code=201)
def create_case(payload: CaseCreate, db: DB, user: Citizen):
    if not user.onboarding_completed_at:
        raise HTTPException(403, "Complete identity verification before creating a report")
    case, passphrase = create_anonymous(
        db,
        payload.title,
        payload.description,
        payload.targeted_person,
        payload.safety_signals,
        citizen_id=user.id,
    )
    return CaseCreated(
        complaint_id=case.complaint_id,
        passphrase=passphrase,
        warning="Save this passphrase now. It is shown once and cannot be recovered.",
    )


@router.post("/cases/{case_id}/witnesses", status_code=201)
def invite_witness(case_id: str, payload: WitnessInviteIn, db: DB, user: Citizen):
    case = db.scalar(select(Case).where(Case.complaint_id == case_id.upper()))
    if not case:
        raise HTTPException(404, "Case not found")
    try:
        row, raw = invite(db, case, user, payload.label, payload.relationship)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "id": row.id,
        "witness_token": raw,
        "expires_at": row.expires_at,
        "warning": "Share this token privately. It is shown once.",
    }


@router.get("/cases/{case_id}/witnesses")
def list_witnesses(case_id: str, db: DB, user: Citizen):
    case = db.scalar(select(Case).where(Case.complaint_id == case_id.upper()))
    if not case or case.citizen_id != user.id:
        raise HTTPException(404, "Case not found")
    rows = db.scalars(
        select(WitnessInvite)
        .where(WitnessInvite.case_id == case.id)
        .order_by(WitnessInvite.created_at.desc())
        .limit(20)
    ).all()
    # Status only: the case owner must never read what a witness wrote.
    return {"items": [status_view(row) for row in rows]}


@router.post("/cases/{case_id}/witnesses/{witness_id}/cancel")
def cancel_witness(case_id: str, witness_id: str, db: DB, user: Citizen):
    case = db.scalar(select(Case).where(Case.complaint_id == case_id.upper()))
    row = db.get(WitnessInvite, witness_id)
    if not case or case.citizen_id != user.id or not row or row.case_id != case.id:
        raise HTTPException(404, "Witness invitation not found")
    try:
        cancel_invite(db, row, user)
    except PermissionError as exc:
        raise HTTPException(403, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return status_view(row)
