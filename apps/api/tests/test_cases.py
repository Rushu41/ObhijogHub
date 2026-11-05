from sqlalchemy import select

from app.core.config import settings
from app.models import CaseAccess, Identity
from app.services.audit import verify_chain
from app.services.cases import authenticate_case, create_anonymous
from app.services.identity import begin_otp, upgrade, verify_otp


def new_case(db):
    return create_anonymous(
        db, "Threatening messages", "I received repeated threatening messages online.", True
    )


def test_anonymous_secret_and_tracking(db):
    case, passphrase = new_case(db)
    assert len(passphrase.split()) == 6
    access = db.get(CaseAccess, case.id)
    assert case.privacy_level == 1
    assert passphrase not in access.passphrase_hash
    assert db.scalar(select(Identity)) is None
    assert authenticate_case(db, case.complaint_id, "wrong words here") is None
    assert authenticate_case(db, case.complaint_id, passphrase).id == case.id
    assert verify_chain(db)


def test_dev_otp_upgrade_encrypts_identity(db):
    case, _ = new_case(db)
    challenge, code = begin_otp(db, case, "01712345678")
    assert not verify_otp(db, case, challenge.id, "000000" if code != "000000" else "111111")
    assert verify_otp(db, case, challenge.id, code)
    upgraded = upgrade(db, case, challenge.id, 3, "Example User", None)
    assert upgraded.privacy_level == 3
    identity = db.scalar(select(Identity))
    assert b"01712345678" not in identity.phone_encrypted
    assert b"Example User" not in identity.name_encrypted
    assert len(identity.phone_hmac) == 64
    assert verify_chain(db)


def test_otp_off_without_provider(db, monkeypatch):
    case, _ = new_case(db)
    monkeypatch.setenv("DEV_OTP_ENABLED", "false")
    settings.cache_clear()
    try:
        begin_otp(db, case, "01712345678")
    except RuntimeError as exc:
        assert "not configured" in str(exc)
    else:
        raise AssertionError("OTP should fail without configured provider")
