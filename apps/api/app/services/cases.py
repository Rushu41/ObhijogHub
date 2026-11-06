import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import generate_passphrase, hash_secret, utcnow, verify_secret
from app.models import Case, CaseAccess, CaseEvent
from app.services.audit import append_audit
from app.services.severity import initial_severity, serialise_signals


def create_anonymous(
    db: Session,
    title: str,
    description: str,
    targeted_person: bool,
    safety_signals: list[str] | None = None,
    citizen_id: str | None = None,
) -> tuple[Case, str]:
    signals = safety_signals or []
    passphrase = generate_passphrase()
    complaint_id = "OBH-" + secrets.token_hex(6).upper()
    case = Case(
        citizen_id=citizen_id,
        complaint_id=complaint_id,
        privacy_level=3 if citizen_id else 1,
        title=title,
        description=description,
        targeted_person=targeted_person,
        safety_signals=serialise_signals(signals),
        severity=initial_severity(db, signals),
    )
    db.add(case)
    db.flush()
    db.add(CaseAccess(case_id=case.id, passphrase_hash=hash_secret(passphrase)))
    db.add(
        CaseEvent(
            case_id=case.id,
            actor_role="victim",
            old_status=None,
            new_status="Submitted",
            reason="Registered citizen report submitted"
            if citizen_id
            else "Anonymous report submitted",
        )
    )
    append_audit(db, "case.created", case.id, citizen_id)
    db.commit()
    return case, passphrase


def authenticate_case(db: Session, complaint_id: str, passphrase: str) -> Case | None:
    case = db.scalar(select(Case).where(Case.complaint_id == complaint_id))
    if case is None:
        return None
    access = db.get(CaseAccess, case.id)
    if (
        access.locked_until
        and access.locked_until.replace(tzinfo=access.locked_until.tzinfo or utcnow().tzinfo)
        > utcnow()
    ):
        return None
    if not verify_secret(access.passphrase_hash, " ".join(passphrase.strip().split())):
        access.failed_attempts += 1
        if access.failed_attempts >= 5:
            access.locked_until = utcnow() + timedelta(minutes=15)
            access.failed_attempts = 0
        db.commit()
        return None
    access.failed_attempts = 0
    access.locked_until = None
    db.commit()
    return case
