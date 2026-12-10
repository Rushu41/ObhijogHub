"""Case-scoped witness invitations with witness-controlled contact consent."""

from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decrypt_identity, encrypt_identity, token, token_hash, utcnow
from app.models import Case, CaseEvent, CitizenUser, Evidence, WitnessInvite
from app.services.audit import append_audit
from app.services.evidence_adapters import TIMESTAMP_LOCAL_ONLY


def invite(
    db: Session, case: Case, citizen: CitizenUser, label: str, relationship: str
) -> tuple[WitnessInvite, str]:
    if case.citizen_id != citizen.id:
        raise ValueError("Only the report owner can invite a witness")
    if case.status == "Closed":
        raise ValueError("A closed case cannot accept new witness invitations")
    active = db.scalars(
        select(WitnessInvite).where(
            WitnessInvite.case_id == case.id,
            WitnessInvite.status.in_(["invited", "submitted"]),
        )
    ).all()
    if len(active) >= 10:
        raise ValueError("This case already has the maximum of 10 witness invitations")
    raw = token()
    row = WitnessInvite(
        case_id=case.id,
        invited_by_citizen_id=citizen.id,
        token_hash=token_hash(raw),
        label_encrypted=encrypt_identity(label.strip()) if label.strip() else None,
        relationship_encrypted=encrypt_identity(relationship.strip())
        if relationship.strip()
        else None,
        expires_at=utcnow() + timedelta(days=14),
    )
    db.add(row)
    db.flush()
    append_audit(db, "witness.invited", row.id, citizen.id)
    db.commit()
    return row, raw


WITNESS_GUIDANCE = (
    "Describe only what you personally saw or received. You are not being asked to "
    "support any outcome, and you may decline to take part."
)


def is_expired(row: WitnessInvite) -> bool:
    return row.expires_at.replace(tzinfo=row.expires_at.tzinfo or utcnow().tzinfo) <= utcnow()


def effective_status(row: WitnessInvite) -> str:
    """Unused invitations past their expiry are reported as expired, not as still open."""
    if row.status == "invited" and is_expired(row):
        return "expired"
    return row.status


def by_token(db: Session, raw: str) -> WitnessInvite | None:
    row = db.scalar(select(WitnessInvite).where(WitnessInvite.token_hash == token_hash(raw)))
    if not row or row.status == "cancelled":
        return None
    if row.status == "invited" and is_expired(row):
        return None
    return row


def limited_case_status(db: Session, case: Case | None) -> dict:
    """Minimum ongoing status for a linked witness: fixed status wording and update time only."""
    if not case:
        return {"case_status": None, "case_updated_at": None}
    latest = db.scalar(
        select(CaseEvent.created_at)
        .where(CaseEvent.case_id == case.id)
        .order_by(CaseEvent.created_at.desc())
        .limit(1)
    )
    return {
        "case_status": case.status,
        "case_updated_at": latest or case.created_at,
    }


def witness_evidence_item(row: Evidence) -> dict:
    return {
        "evidence_id": row.id,
        "filename": row.original_filename,
        "media_type": row.media_type,
        "size": row.size,
        "sha256": row.sha256,
        "uploader_role": row.uploader_role,
        "local_sealed_at": row.local_sealed_at,
        "timestamp_status": (
            "RFC 3161 token recorded"
            if row.trusted_timestamp_reference
            else TIMESTAMP_LOCAL_ONLY
        ),
        "integrity_failed": row.integrity_failed,
    }


def witness_evidence_list(db: Session, row: WitnessInvite) -> list[dict]:
    """Only evidence sealed under this witness invitation — never victim or other witness files."""
    items = db.scalars(
        select(Evidence)
        .where(Evidence.case_id == row.case_id, Evidence.witness_invite_id == row.id)
        .order_by(Evidence.local_sealed_at)
    ).all()
    return [witness_evidence_item(item) for item in items]


def submit(
    db: Session,
    row: WitnessInvite,
    statement: str,
    contact: str,
    contact_consent: bool,
    truth_attested: bool,
) -> WitnessInvite:
    if row.status != "invited":
        raise ValueError("This witness invitation has already been used")
    if len(statement.strip()) < 20:
        raise ValueError("The witness statement must contain at least 20 characters")
    if len(statement.strip()) > 8000 or len(contact.strip()) > 320:
        raise ValueError("Witness information is too long")
    if contact_consent and not contact.strip():
        raise ValueError("Contact information is required when contact consent is granted")
    if not truth_attested:
        raise ValueError(
            "The witness must attest that the statement is accurate to their knowledge"
        )
    row.statement_encrypted = encrypt_identity(statement.strip())
    row.contact_encrypted = encrypt_identity(contact.strip()) if contact.strip() else None
    row.contact_consent = contact_consent
    row.truth_attested = True
    row.status = "submitted"
    row.submitted_at = utcnow()
    append_audit(db, "witness.statement_submitted", row.id)
    db.commit()
    return row


def cancel_invite(db: Session, row: WitnessInvite, citizen: CitizenUser) -> WitnessInvite:
    """The report owner may withdraw an unused invitation; the token stops working at once."""
    if row.invited_by_citizen_id != citizen.id:
        raise PermissionError("Only the person who sent this invitation can cancel it")
    if row.status != "invited":
        raise ValueError("Only an unused invitation can be cancelled")
    row.status = "cancelled"
    append_audit(db, "witness.invitation_cancelled", row.id, citizen.id)
    db.commit()
    return row


def status_view(row: WitnessInvite) -> dict:
    """Citizen-facing view: invitation progress only, never the witness's own statement."""
    return {
        "id": row.id,
        "status": effective_status(row),
        "label": decrypt_identity(row.label_encrypted) if row.label_encrypted else None,
        "relationship": (
            decrypt_identity(row.relationship_encrypted) if row.relationship_encrypted else None
        ),
        "created_at": row.created_at,
        "expires_at": row.expires_at,
        "submitted_at": row.submitted_at,
    }


def statement_view(row: WitnessInvite) -> dict:
    """Reviewer/officer view. Contact details are excluded; they need a consented reveal."""
    return {
        "id": row.id,
        "status": effective_status(row),
        "label": decrypt_identity(row.label_encrypted) if row.label_encrypted else None,
        "relationship": (
            decrypt_identity(row.relationship_encrypted) if row.relationship_encrypted else None
        ),
        "statement": decrypt_identity(row.statement_encrypted) if row.statement_encrypted else None,
        "contact_consent": row.contact_consent,
        "truth_attested": row.truth_attested,
        "submitted_at": row.submitted_at,
    }


def reveal_contact(db: Session, row: WitnessInvite, officer_id: str) -> str:
    if row.status != "submitted" or not row.contact_consent or not row.contact_encrypted:
        raise ValueError("The witness did not consent to officer contact")
    append_audit(db, "witness.contact_revealed", row.id, officer_id)
    db.commit()
    return decrypt_identity(row.contact_encrypted)
