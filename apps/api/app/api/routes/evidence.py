from typing import Annotated

from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.responses import JSONResponse, Response
from sqlalchemy import select

from app.api.deps import DB, require_case
from app.models import Evidence
from app.schemas import CaseCredentials
from app.services.evidence import (
    MAX_EVIDENCE_BYTES,
    EvidenceTooLarge,
    find_duplicate,
    forensic_error_map,
    forensic_report,
    read_derivative,
    read_verified,
    seal,
)
from app.services.evidence_adapters import (
    MALWARE_SCAN_NOT_CONFIGURED,
    TIMESTAMP_LOCAL_ONLY,
)
from app.services.forensics import FORENSIC_TYPES

router = APIRouter(prefix="/evidence", tags=["evidence"])


def metadata(row: Evidence):
    return {
        "evidence_id": row.id,
        "filename": row.original_filename,
        "media_type": row.media_type,
        "size": row.size,
        "sha256": row.sha256,
        "uploader_role": row.uploader_role,
        "local_sealed_at": row.local_sealed_at,
        "trusted_timestamp": row.trusted_timestamp_reference,
        "timestamp_status": (
            "RFC 3161 token recorded"
            if row.trusted_timestamp_reference
            else TIMESTAMP_LOCAL_ONLY
        ),
        "malware_scan_status": MALWARE_SCAN_NOT_CONFIGURED,
        "integrity_failed": row.integrity_failed,
        "forensics_available": row.media_type in FORENSIC_TYPES,
        "sanitised_copy_available": bool(row.derivative_storage_key),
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
    content = await file.read(MAX_EVIDENCE_BYTES + 1)
    if len(content) > MAX_EVIDENCE_BYTES:
        raise HTTPException(413, "File exceeds the maximum evidence size")
    if not content:
        raise HTTPException(400, "The uploaded file is empty")
    existing = find_duplicate(db, case, content)
    if existing is not None:
        # Retried or repeated uploads of identical bytes return the original sealed record.
        return JSONResponse(
            jsonable_encoder({**metadata(existing), "duplicate": True}), status_code=200
        )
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
    except EvidenceTooLarge as exc:
        raise HTTPException(413, str(exc))
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {**metadata(row), "duplicate": False}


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


def _case_evidence(db, evidence_id: str, payload: CaseCredentials) -> Evidence:
    case = require_case(db, payload)
    row = db.get(Evidence, evidence_id)
    if not row or row.case_id != case.id:
        raise HTTPException(404, "Evidence not found")
    return row


def _png(content: bytes) -> Response:
    return Response(
        content,
        media_type="image/png",
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.post("/{evidence_id}/forensics")
def forensics(evidence_id: str, payload: CaseCredentials, db: DB):
    """Signs of manipulation with reasons and a plain-Bangla summary for the victim."""
    row = _case_evidence(db, evidence_id, payload)
    try:
        return {"evidence_id": row.id, **forensic_report(db, row)}
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.post("/{evidence_id}/forensics/error-map")
def forensics_error_map(evidence_id: str, payload: CaseCredentials, db: DB):
    row = _case_evidence(db, evidence_id, payload)
    try:
        return _png(forensic_error_map(db, row))
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.post("/{evidence_id}/sanitised")
def sanitised_copy(evidence_id: str, payload: CaseCredentials, db: DB):
    """A copy without metadata or location, safe for the victim to use in a reverse image search."""
    row = _case_evidence(db, evidence_id, payload)
    try:
        return _png(read_derivative(db, row, None, "evidence.victim_sanitised_copy"))
    except ValueError as exc:
        raise HTTPException(409, str(exc))


@router.post("/certificate")
def certificate(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    rows = db.scalars(
        select(Evidence).where(Evidence.case_id == case.id).order_by(Evidence.local_sealed_at)
    ).all()
    return {"complaint_id": case.complaint_id, "items": [metadata(row) for row in rows]}
