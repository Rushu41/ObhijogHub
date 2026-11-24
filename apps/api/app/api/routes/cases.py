from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from pydantic import Field
from sqlalchemy import select, update

from app.api.deps import DB, require_case
from app.core.config import settings
from app.core.security import utcnow
from app.models import CaseEvent, CaseMessage, ConsentRecord, Notification
from app.schemas import (
    CaseCreate,
    CaseCreated,
    CaseCredentials,
    CaseOut,
    ConsentGrant,
    ConsentRevoke,
    EventOut,
    IdentityUpgrade,
    OTPStart,
    OTPVerify,
)
from app.services.cases import create_anonymous
from app.services.consent import grant, revoke
from app.services.drafts import approve_draft, latest_draft
from app.services.enforcement import appeal_status, submit_appeal
from app.services.identity import begin_otp, upgrade, verify_otp
from app.services.report_pack import build_report_pack
from app.services.workflow import raise_severity, reopen, send_message

router = APIRouter(prefix="/cases", tags=["cases"])


class CaseText(CaseCredentials):
    body: str = Field(min_length=1, max_length=3000)


class NotificationsRead(CaseCredentials):
    notification_ids: list[str] | None = Field(default=None, max_length=100)


class FalseReportAppealIn(CaseCredentials):
    statement: str = Field(min_length=50, max_length=3000)


class ReopenRequest(CaseCredentials):
    reason: str = Field(min_length=5, max_length=500)


class SeverityRaise(CaseCredentials):
    severity: str
    reason: str = Field(min_length=5, max_length=500)


class DraftApprove(CaseCredentials):
    text_bn: str = Field(min_length=20, max_length=10000)
    text_en: str = Field(min_length=20, max_length=10000)


@router.post("/anonymous", response_model=CaseCreated, status_code=201)
def anonymous(payload: CaseCreate, db: DB):
    if settings().require_citizen_login:
        raise HTTPException(
            403, "Sign in and complete identity verification before creating a report"
        )
    case, passphrase = create_anonymous(
        db, payload.title, payload.description, payload.targeted_person, payload.safety_signals
    )
    return CaseCreated(
        complaint_id=case.complaint_id,
        passphrase=passphrase,
        warning="Save this passphrase now. It is shown once and cannot be recovered.",
    )


@router.post("/track", response_model=CaseOut)
def track(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    events = db.scalars(
        select(CaseEvent).where(CaseEvent.case_id == case.id).order_by(CaseEvent.created_at)
    ).all()
    return CaseOut(
        complaint_id=case.complaint_id,
        title=case.title,
        description=case.description,
        status=case.status,
        severity=case.severity,
        privacy_level=case.privacy_level,
        created_at=case.created_at,
        assigned_officer_id=case.assigned_staff_id,
        events=[EventOut(status=e.new_status, at=e.created_at, reason=e.reason) for e in events],
    )


@router.post("/identity/otp/start")
def otp_start(payload: OTPStart, db: DB):
    case = require_case(db, payload)
    try:
        challenge, code = begin_otp(db, case, payload.phone)
    except RuntimeError:
        raise HTTPException(503, "OTP provider is not configured")
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "challenge_id": challenge.id,
        "expires_in_seconds": 600,
        "development_code": code if settings().dev_otp_enabled else None,
        "mode": "development mock; no SMS sent",
    }


@router.post("/identity/otp/verify")
def otp_verify(payload: OTPVerify, db: DB):
    case = require_case(db, payload)
    if not verify_otp(db, case, payload.challenge_id, payload.code):
        raise HTTPException(400, "Invalid or expired challenge")
    return {"verified": True}


@router.post("/identity/upgrade")
def identity_upgrade(payload: IdentityUpgrade, db: DB):
    case = require_case(db, payload)
    try:
        upgraded = upgrade(
            db, case, payload.challenge_id, payload.level, payload.name, payload.representative
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"complaint_id": upgraded.complaint_id, "privacy_level": upgraded.privacy_level}


@router.post("/messages", status_code=201)
def victim_message(payload: CaseText, db: DB):
    case = require_case(db, payload)
    item = send_message(db, case, "victim", None, payload.body)
    return {"id": item.id, "at": item.created_at}


@router.post("/messages/list")
def victim_messages(
    payload: CaseCredentials,
    db: DB,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    case = require_case(db, payload)
    items = db.scalars(
        select(CaseMessage)
        .where(CaseMessage.case_id == case.id)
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


@router.post("/notifications")
def victim_notifications(
    payload: CaseCredentials,
    db: DB,
    limit: Annotated[int, Query(ge=1, le=50)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
):
    case = require_case(db, payload)
    items = db.scalars(
        select(Notification)
        .where(Notification.case_id == case.id, Notification.recipient_role == "victim")
        .order_by(Notification.created_at.desc())
        .limit(limit)
        .offset(offset)
    ).all()
    return {
        "items": [
            {
                "id": item.id,
                "text": item.text,
                "at": item.created_at,
                "read": item.read_at is not None,
            }
            for item in items
        ]
    }


@router.post("/notifications/read")
def mark_notifications_read(payload: NotificationsRead, db: DB):
    """Mark the victim's notifications read; repeating the call changes nothing further."""
    case = require_case(db, payload)
    query = update(Notification).where(
        Notification.case_id == case.id,
        Notification.recipient_role == "victim",
        Notification.read_at.is_(None),
    )
    if payload.notification_ids is not None:
        query = query.where(Notification.id.in_(payload.notification_ids))
    result = db.execute(query.values(read_at=utcnow()))
    db.commit()
    return {"marked_read": result.rowcount or 0}


@router.post("/false-report/appeal", status_code=201)
def false_report_appeal(payload: FalseReportAppealIn, db: DB):
    """Case credentials, not a citizen session, so a suspended account can still appeal."""
    case = require_case(db, payload)
    try:
        appeal = submit_appeal(db, case, payload.statement)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"appeal_id": appeal.id, "status": appeal.status}


@router.post("/false-report/status")
def false_report_status(payload: CaseCredentials, db: DB):
    return appeal_status(db, require_case(db, payload))


@router.post("/reopen")
def reopen_case(payload: ReopenRequest, db: DB):
    case = require_case(db, payload)
    try:
        reopen(db, case, payload.reason)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"status": case.status}


@router.post("/severity/raise")
def victim_raise_severity(payload: SeverityRaise, db: DB):
    case = require_case(db, payload)
    try:
        raise_severity(db, case, payload.severity, payload.reason)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"severity": case.severity}


@router.post("/draft")
def get_draft(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    item = latest_draft(db, case.id)
    if item is None:
        raise HTTPException(404, "No draft is ready")
    return {
        "version": item.version,
        "text_bn": item.text_bn,
        "text_en": item.text_en,
        "approved": item.approved_at is not None,
        "disclaimer": "Possible offences only; this is not legal advice.",
    }


@router.post("/draft/approve")
def approve(payload: DraftApprove, db: DB):
    case = require_case(db, payload)
    try:
        item = approve_draft(db, case, payload.text_bn, payload.text_en)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"version": item.version, "approved_at": item.approved_at}


@router.post("/consent/grant")
def grant_consent(payload: ConsentGrant, db: DB):
    case = require_case(db, payload)
    try:
        item = grant(db, case, payload.recipient_staff_id, payload.purpose, payload.fields)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {
        "consent_id": item.id,
        "version": item.version,
        "fields": item.fields,
        "recipient_staff_id": item.recipient_staff_id,
        "purpose": item.purpose,
    }


@router.post("/consent/revoke")
def revoke_consent(payload: ConsentRevoke, db: DB):
    case = require_case(db, payload)
    try:
        revoke(db, case, payload.consent_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return {"revoked": True}


@router.post("/consent/list")
def list_consents(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    items = db.scalars(
        select(ConsentRecord)
        .where(ConsentRecord.case_id == case.id)
        .order_by(ConsentRecord.version.desc())
        .limit(50)
    ).all()
    return {
        "items": [
            {
                "id": item.id,
                "version": item.version,
                "recipient_staff_id": item.recipient_staff_id,
                "purpose": item.purpose,
                "fields": item.fields,
                "granted_at": item.granted_at,
                "revoked": item.revoked_at is not None,
            }
            for item in items
        ]
    }


@router.post("/report-pack")
def report_pack(payload: CaseCredentials, db: DB):
    case = require_case(db, payload)
    try:
        pdf = build_report_pack(db, case)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    return Response(
        pdf,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{case.complaint_id}.pdf"',
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
