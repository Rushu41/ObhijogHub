from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from app.api.deps import DB
from app.models import Case
from app.services.witnesses import WITNESS_GUIDANCE, by_token, submit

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
    return {
        "status": row.status,
        "complaint_id": case.complaint_id if case else None,
        "case_title": case.title if case else None,
        "expires_at": row.expires_at,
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
