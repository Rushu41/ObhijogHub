"""Phone OTP is a development-only adapter until a real provider is configured."""

import re
import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import encrypt_identity, hash_secret, phone_lookup, utcnow, verify_secret
from app.models import Case, Identity, OTPChallenge
from app.services.audit import append_audit


def normalize_phone(value: str) -> str:
    digits = re.sub(r"[\s-]", "", value)
    if re.fullmatch(r"01[3-9]\d{8}", digits):
        return "+88" + digits
    if re.fullmatch(r"\+8801[3-9]\d{8}", digits):
        return digits
    raise ValueError("Enter a valid Bangladesh mobile number")


def begin_otp(db: Session, case: Case, phone: str) -> tuple[OTPChallenge, str]:
    if not settings().dev_otp_enabled or settings().app_env != "development":
        raise RuntimeError("OTP provider is not configured")
    normalized = normalize_phone(phone)
    lookup = phone_lookup(normalized)
    recent = db.scalars(
        select(OTPChallenge).where(
            OTPChallenge.case_id == case.id,
            OTPChallenge.expires_at > utcnow() - timedelta(minutes=10),
        )
    ).all()
    if len(recent) >= 3:
        raise ValueError("Too many OTP requests; try again later")
    code = f"{secrets.randbelow(1_000_000):06d}"
    row = OTPChallenge(
        case_id=case.id,
        phone_hmac=lookup,
        phone_encrypted=encrypt_identity(normalized),
        code_hash=hash_secret(code),
        expires_at=utcnow() + timedelta(minutes=10),
    )
    db.add(row)
    db.flush()
    append_audit(db, "otp.started.dev", case.id)
    db.commit()
    return row, code


def verify_otp(db: Session, case: Case, challenge_id: str, code: str) -> bool:
    row = db.get(OTPChallenge, challenge_id)
    if not row or row.case_id != case.id or row.consumed_at or row.verified_at:
        return False
    if row.expires_at.replace(tzinfo=row.expires_at.tzinfo or utcnow().tzinfo) <= utcnow():
        return False
    if row.attempts >= 3:
        return False
    row.attempts += 1
    if not verify_secret(row.code_hash, code):
        db.commit()
        return False
    row.verified_at = utcnow()
    append_audit(db, "otp.verified.dev", case.id)
    db.commit()
    return True


def upgrade(
    db: Session,
    case: Case,
    challenge_id: str,
    level: int,
    name: str | None,
    representative: str | None,
) -> Case:
    row = db.get(OTPChallenge, challenge_id)
    if not row or row.case_id != case.id or not row.verified_at or row.consumed_at:
        raise ValueError("A verified OTP challenge is required")
    if level not in (2, 3) or (level == 3 and not name):
        raise ValueError("Level 3 requires a name")
    if level < case.privacy_level:
        raise ValueError("Privacy level cannot be lowered")
    identity = db.scalar(select(Identity).where(Identity.case_id == case.id))
    if identity is None:
        identity = Identity(
            case_id=case.id, phone_hmac=row.phone_hmac, phone_encrypted=row.phone_encrypted
        )
        db.add(identity)
    else:
        identity.phone_hmac = row.phone_hmac
        identity.phone_encrypted = row.phone_encrypted
    identity.name_encrypted = encrypt_identity(name) if name else identity.name_encrypted
    identity.representative_encrypted = encrypt_identity(representative) if representative else None
    case.privacy_level = level
    row.consumed_at = utcnow()
    append_audit(db, "case.identity_upgraded", case.id)
    db.commit()
    return case
