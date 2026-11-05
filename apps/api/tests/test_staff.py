from app.core.security import totp_code
from app.services.staff import create_staff, login, logout, session_user


def test_staff_mfa_and_session(db):
    admin, secret = create_staff(
        db, "admin@example.test", "correct horse battery staple", "administrator"
    )
    bad_code = "000000" if totp_code(secret) != "000000" else "111111"
    assert login(db, admin.email, "correct horse battery staple", bad_code) is None
    assert login(db, admin.email, "wrong long password", totp_code(secret)) is None
    raw, user = login(db, admin.email, "correct horse battery staple", totp_code(secret))
    assert user.role == "administrator"
    assert session_user(db, raw).id == admin.id
    logout(db, raw)
    assert session_user(db, raw) is None


def test_reviewer_role_is_distinct(db):
    reviewer, secret = create_staff(
        db, "reviewer@example.test", "another strong password", "reviewer"
    )
    raw, user = login(db, reviewer.email, "another strong password", totp_code(secret))
    assert user.role == "reviewer"
    assert session_user(db, raw).role != "administrator"
