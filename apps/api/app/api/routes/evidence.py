from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from sqlalchemy import select

from app.api.deps import DB, require_case
from app.models import Evidence
from app.schemas import CaseCredentials
from app.services.evidence import read_verified, seal

router = APIRouter(prefix="/evidence", tags=["evidence"])


def metadata(row: Evidence):
    return {
        "evidence_id": row.id,
        "filename": row.original_filename,
        "media_type": row.media_type,
        "size": row.size,
        "sha256": row.sha256,
        "local_sealed_at": row.local_sealed_at,
        "trusted_timestamp": None,
        "timestamp_status": "local timestamp only; RFC 3161 unavailable",
        "integrity_failed": row.integrity_failed,
    }


@router.post("/upload", status_code=201)
async def upload(
    db: DB,
    complaint_id: Annotated[str, Form()],
    passphrase: Annotated[str, Form()],
    approved: Annotated[bool, Form()],
    file: Annotated[UploadFile, File()],
    source_url: Annotated[str | None, Form()] = None,
):
    case = require_case(db, CaseCredentials(complaint_id=complaint_id, passphrase=passphrase))
    if not approved:
        raise HTTPException(400, "Explicit approval is required")
    # A bounded read prevents untrusted clients from streaming unlimited data into memory.
    content = await file.read(100 * 1024 * 1024 + 1)
    try:
        row = seal(
            db,
            case,
            file.filename or "evidence",
            file.content_type or "",
            content,
            approved,
            source_url,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return metadata(row)


@router.post("/{evidence_id}/download")
def download(evidence_id: str, payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    row = db.get(Evidence, evidence_id)
    if not row or row.case_id != case.id:
        raise HTTPException(404, "Evidence not found")
    try:
        content = read_verified(db, row)
    except ValueError as exc:
        raise HTTPException(409, str(exc))
    return Response(
        content,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f'attachment; filename="{row.id}"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.post("/certificate")
def certificate(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    rows = db.scalars(
        select(Evidence).where(Evidence.case_id == case.id).order_by(Evidence.local_sealed_at)
    ).all()
    return {"complaint_id": case.complaint_id, "items": [metadata(row) for row in rows]}
