"""Citizen credentials, revocable sessions, and verified onboarding."""

import re
from datetime import date

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import (
    encrypt_identity,
    expiry,
    hash_secret,
    identity_lookup,
    phone_lookup,
    token,
    token_hash,
    utcnow,
    verify_secret,
)
from app.models import (
    CitizenIdentityDocument,
    CitizenProfile,
    CitizenSession,
    CitizenUser,
)
from app.services.audit import append_audit
from app.services.identity import normalize_phone

EMAIL = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]+$")


def normalize_email(value: str) -> str:
    email = value.strip().lower()
    if len(email) > 320 or not EMAIL.fullmatch(email):
        raise ValueError("Enter a valid email address")
    return email


def register(db: Session, email: str, password: str) -> tuple[CitizenUser, str]:
    email = normalize_email(email)
    if len(password) < 12:
        raise ValueError("Password must contain at least 12 characters")
    if db.scalar(select(CitizenUser.id).where(CitizenUser.email == email)):
        raise ValueError("An account already uses this email")
    user = CitizenUser(email=email, password_hash=hash_secret(password))
    db.add(user)
    db.flush()
    raw = token()
    db.add(CitizenSession(citizen_id=user.id, token_hash=token_hash(raw), expires_at=expiry(60)))
    append_audit(db, "citizen.registered", user.id, user.id)
    db.commit()
    return user, raw


def login(db: Session, email: str, password: str) -> tuple[CitizenUser, str] | None:
    try:
        email = normalize_email(email)
    except ValueError:
        return None
    user = db.scalar(select(CitizenUser).where(CitizenUser.email == email))
    if not user or not verify_secret(user.password_hash, password):
        return None
    if not user.active:
        raise PermissionError(
            "This account is suspended. Existing case access remains available for review."
        )
    raw = token()
    db.add(CitizenSession(citizen_id=user.id, token_hash=token_hash(raw), expires_at=expiry(60)))
    append_audit(db, "citizen.login", user.id, user.id)
    db.commit()
    return user, raw


def session_user(db: Session, bearer: str) -> CitizenUser | None:
    row = db.scalar(select(CitizenSession).where(CitizenSession.token_hash == token_hash(bearer)))
    if (
        not row
        or row.revoked_at
        or row.expires_at.replace(tzinfo=row.expires_at.tzinfo or utcnow().tzinfo) <= utcnow()
        or not row.citizen.active
    ):
        return None
    return row.citizen


def logout(db: Session, bearer: str) -> None:
    row = db.scalar(select(CitizenSession).where(CitizenSession.token_hash == token_hash(bearer)))
    if row and not row.revoked_at:
        row.revoked_at = utcnow()
        append_audit(db, "citizen.logout", row.citizen_id, row.citizen_id)
        db.commit()


def normalize_nid(value: str) -> str:
    translation = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")
    digits = re.sub(r"[\s-]", "", value.translate(translation))
    if not digits.isascii() or not digits.isdigit() or len(digits) not in (10, 13, 17):
        raise ValueError("NID number must contain 10, 13, or 17 digits")
    return digits


def complete_onboarding(
    db: Session,
    citizen: CitizenUser,
    document_id: str,
    confirmed_nid: str,
    full_name: str,
    phone: str,
    date_of_birth: date,
    district: str,
) -> CitizenProfile:
    if citizen.onboarding_completed_at:
        raise ValueError("Onboarding is already complete")
    document = db.get(CitizenIdentityDocument, document_id)
    if not document or document.citizen_id != citizen.id or document.status != "pending":
        raise ValueError("Upload an NID document first")
    nid = normalize_nid(confirmed_nid)
    if not full_name.strip() or len(full_name.strip()) > 200:
        raise ValueError("Enter your full name")
    if not district.strip() or len(district.strip()) > 120:
        raise ValueError("Enter your district")
    if date_of_birth >= utcnow().date():
        raise ValueError("Enter a valid date of birth")
    normalized_phone = normalize_phone(phone)
    fingerprint = identity_lookup(nid)
    if db.scalar(select(CitizenProfile.citizen_id).where(CitizenProfile.nid_hmac == fingerprint)):
        raise ValueError("This NID is already linked to an account")
    profile = CitizenProfile(
        citizen_id=citizen.id,
        full_name_encrypted=encrypt_identity(full_name.strip()),
        phone_encrypted=encrypt_identity(normalized_phone),
        phone_hmac=phone_lookup(normalized_phone),
        date_of_birth_encrypted=encrypt_identity(date_of_birth.isoformat()),
        district_encrypted=encrypt_identity(district.strip()),
        nid_number_encrypted=encrypt_identity(nid),
        nid_hmac=fingerprint,
        identity_document_id=document.id,
    )
    document.status = "confirmed"
    document.confirmed_at = utcnow()
    citizen.onboarding_completed_at = utcnow()
    db.add(profile)
    append_audit(db, "citizen.identity_confirmed", citizen.id, citizen.id)
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ValueError("This identity is already linked to an account") from exc
    return profile
