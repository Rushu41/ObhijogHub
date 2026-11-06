from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.security import decrypt_identity, utcnow
from app.models import (
    Case,
    CitizenProfile,
    ConsentRecord,
    Identity,
    IdentityDisclosure,
    StaffUser,
)
from app.services.audit import append_audit


def grant(db: Session, case: Case, recipient_id: str, purpose: str, fields: str) -> ConsentRecord:
    if case.privacy_level < 2 or case.assigned_staff_id != recipient_id:
        raise ValueError("Consent must name the assigned officer on a verified case")
    if fields not in ("phone", "name", "phone,name"):
        raise ValueError("Unknown disclosure fields")
    if "name" in fields and case.privacy_level < 3:
        raise ValueError("Name is not available at this privacy level")
    if len(purpose.strip()) < 10:
        raise ValueError("A specific disclosure purpose is required")
    active = db.scalars(
        select(ConsentRecord).where(
            ConsentRecord.case_id == case.id,
            ConsentRecord.recipient_staff_id == recipient_id,
            ConsentRecord.revoked_at.is_(None),
        )
    ).all()
    for prior in active:
        prior.revoked_at = utcnow()
    version = (
        db.scalar(select(func.max(ConsentRecord.version)).where(ConsentRecord.case_id == case.id))
        or 0
    ) + 1
    row = ConsentRecord(
        case_id=case.id,
        recipient_staff_id=recipient_id,
        purpose=purpose.strip(),
        fields=fields,
        version=version,
    )
    db.add(row)
    db.flush()
    append_audit(db, "identity.consent_granted", case.id)
    db.commit()
    return row


def revoke(db: Session, case: Case, consent_id: str) -> None:
    row = db.get(ConsentRecord, consent_id)
    if not row or row.case_id != case.id or row.revoked_at:
        raise ValueError("Active consent not found")
    row.revoked_at = utcnow()
    append_audit(db, "identity.consent_revoked", case.id)
    db.commit()


def disclose(db: Session, case: Case, officer: StaffUser) -> dict[str, str]:
    if case.assigned_staff_id != officer.id or case.routed_unit_id != officer.unit_id:
        raise ValueError("Officer is not assigned to this case")
    consent = db.scalar(
        select(ConsentRecord)
        .where(
            ConsentRecord.case_id == case.id,
            ConsentRecord.recipient_staff_id == officer.id,
            ConsentRecord.revoked_at.is_(None),
        )
        .order_by(ConsentRecord.version.desc())
        .limit(1)
    )
    if not consent:
        raise ValueError("No active case-specific identity consent")
    result: dict[str, str] = {}
    if case.citizen_id:
        profile = db.get(CitizenProfile, case.citizen_id)
        if profile is None:
            raise ValueError("No verified citizen profile is stored")
        if "phone" in consent.fields:
            result["phone"] = decrypt_identity(profile.phone_encrypted)
        if "name" in consent.fields:
            result["name"] = decrypt_identity(profile.full_name_encrypted)
    else:
        identity = db.scalar(select(Identity).where(Identity.case_id == case.id))
        if identity is None:
            raise ValueError("No identity is stored")
        if "phone" in consent.fields:
            result["phone"] = decrypt_identity(identity.phone_encrypted)
        if "name" in consent.fields and identity.name_encrypted:
            result["name"] = decrypt_identity(identity.name_encrypted)
    db.add(
        IdentityDisclosure(
            case_id=case.id,
            staff_id=officer.id,
            consent_id=consent.id,
            consent_version=consent.version,
            purpose=consent.purpose,
            fields=consent.fields,
        )
    )
    append_audit(db, "identity.disclosed", case.id, officer.id)
    db.commit()
    return result
