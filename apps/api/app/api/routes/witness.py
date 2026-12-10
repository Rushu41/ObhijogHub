from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.api.deps import DB
from app.models import Case
from app.services.evidence import (
    MAX_EVIDENCE_BYTES,
    EvidenceTooLarge,
    find_duplicate,
    seal,
)
from app.services.witnesses import (
    WITNESS_GUIDANCE,
    by_token,
    limited_case_status,
    submit,
    witness_evidence_item,
    witness_evidence_list,
)

router = APIRouter(prefix="/witness", tags=["witness"])


class WitnessToken(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class WitnessSubmit(WitnessToken):
    statement: str = Field(min_length=20, max_length=8000)
    contact: str = Field(default="", max_length=320)
    contact_consent: bool = False
    truth_attested: bool = False


@router.post("/invitation")
def invitation(payload: WitnessToken, db: DB):
    row = by_token(db, payload.token)
    if not row:
        raise HTTPException(404, "Witness invitation is invalid or expired")
    case = db.get(Case, row.case_id)
    status_info = limited_case_status(db, case)
    return {
        "status": row.status,
        "complaint_id": case.complaint_id if case else None,
        "case_title": case.title if case else None,
        **status_info,
        "expires_at": row.expires_at,
        "submitted_at": row.submitted_at,
        "can_upload_evidence": bool(case and case.status != "Closed"),
        "evidence": witness_evidence_list(db, row),
        "guidance": WITNESS_GUIDANCE,
    }


@router.post("/statement", status_code=201)
def witness_statement(payload: WitnessSubmit, db: DB):
    row = by_token(db, payload.token)
    if not row:
        raise HTTPException(404, "Witness invitation is invalid or expired")
    try:
        submit(
            db,
            row,
            payload.statement,
            payload.contact,
            payload.contact_consent,
            payload.truth_attested,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "submitted": True,
        "contact_consent": row.contact_consent,
        "truth_attested": row.truth_attested,
    }


@router.post("/evidence", status_code=201)
async def witness_evidence_upload(
    db: DB,
    token: Annotated[str, Form()],
    approved: Annotated[bool, Form()],
    file: Annotated[UploadFile, File()],
    source_url: Annotated[str | None, Form()] = None,
):
    if len(token.strip()) < 20 or len(token.strip()) > 200:
        raise HTTPException(404, "Witness invitation is invalid or expired")
    row = by_token(db, token.strip())
    if not row:
        raise HTTPException(404, "Witness invitation is invalid or expired")
    case = db.get(Case, row.case_id)
    if not case or case.status == "Closed":
        raise HTTPException(400, "A closed case cannot accept new witness evidence")
    if not approved:
        raise HTTPException(400, "Explicit approval is required")
    content = await file.read(MAX_EVIDENCE_BYTES + 1)
    if len(content) > MAX_EVIDENCE_BYTES:
        raise HTTPException(413, "File exceeds the maximum evidence size")
    if not content:
        raise HTTPException(400, "The uploaded file is empty")
    existing = find_duplicate(db, case, content, witness_invite_id=row.id)
    if existing is not None:
        return JSONResponse(
            jsonable_encoder({**witness_evidence_item(existing), "duplicate": True}),
            status_code=200,
        )
    try:
        sealed = seal(
            db,
            case,
            file.filename or "witness-evidence",
            file.content_type or "",
            content,
            approved,
            source_url,
            uploader_role="witness",
            witness_invite_id=row.id,
        )
    except EvidenceTooLarge as exc:
        raise HTTPException(413, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {**witness_evidence_item(sealed), "duplicate": False}
