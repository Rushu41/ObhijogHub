"""Serve the real API with a disposable, fictional dataset for the web browser tests."""
import base64
import json
import os
import runpy
import secrets
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / "apps" / "api"))


def main(directory: Path) -> None:
    os.environ.update(
        APP_ENV="development",
        DATABASE_URL=f"sqlite:///{(directory / 'test.db').as_posix()}",
        FRONTEND_ORIGIN="http://127.0.0.1:5179",
        FRONTEND_ORIGINS="",
        EVIDENCE_STORAGE_DIR=str(directory / "evidence"),
        IDENTITY_DOCUMENT_STORAGE_DIR=str(directory / "identity"),
        IDENTITY_DOCUMENT_STORAGE_MODE="database",
        DEV_OTP_ENABLED="true",
        REQUIRE_CITIZEN_LOGIN="true",
        POLICE_PILOT_ENABLED="false",
        ML_SERVICE_URL="",
        ML_INTERNAL_TOKEN="",
        # Never contact the real XposedOrNot provider during browser tests.
        XON_EMAIL_CHECK_ENABLED="false",
        XON_DOMAIN_MONITORING_ENABLED="false",
        XON_CONTINUOUS_MONITORING_ENABLED="false",
    )
    for key in ("IDENTITY_KEY_BASE64", "EVIDENCE_KEY_BASE64", "PHONE_HMAC_KEY_BASE64", "EXPOSURE_KEY_BASE64", "EXPOSURE_HMAC_KEY_BASE64"):
        os.environ[key] = base64.b64encode(secrets.token_bytes(32)).decode()

    import uvicorn
    from app.core.security import hash_secret, utcnow
    from app.db.base import Base
    from app.db.session import SessionLocal, engine
    from app.models import CaseAccess
    from app.services.cases import create_anonymous
    from app.services.citizens import register
    from app.services.drafts import generate_draft
    from app.services.enforcement import record_false_report
    from app.services.staff import create_staff
    from app.services.workflow import review_case

    Base.metadata.create_all(engine)
    runpy.run_path(str(ROOT / "scripts" / "seed_demo_data.py"), run_name="__main__")
    runpy.run_path(str(ROOT / "scripts" / "seed_demo_legal_rules.py"), run_name="__main__")
    fixture_path = Path(tempfile.gettempdir()) / "obhijoghub-e2e-staff-8019.json"
    fixture_path.unlink(missing_ok=True)
    with SessionLocal() as db:
        citizen, _ = register(db, "fixture@example.test", secrets.token_urlsafe(24))
        reviewer_password = secrets.token_urlsafe(24)
        reviewer, reviewer_totp = create_staff(db, "reviewer@example.test", reviewer_password, "reviewer")
        admin_password = secrets.token_urlsafe(24)
        _, admin_totp = create_staff(db, "admin@example.test", admin_password, "administrator")
        officer, _ = create_staff(db, "officer@example.test", secrets.token_urlsafe(24), "officer")
        case, _ = create_anonymous(db, "Fictional case for browser checks", "Fictional account used for review.", True, citizen_id=citizen.id)
        case.complaint_id = "OBH-BROWSER-DEMO"
        db.get(CaseAccess, case.id).passphrase_hash = hash_secret("six fictional words for browser tests")
        case.assigned_staff_id = officer.id
        review_case(db, case, reviewer, "Medium", None, "Fictional review reason")
        generate_draft(db, case, reviewer)
        record_false_report(db, case, reviewer, "Fictional finding for browser regression coverage.")
        case.status = "Closed"
        case.closed_at = utcnow()
        pending, _ = create_anonymous(
            db, "Fictional pending review", "Fictional case for reviewer decision smoke.",
            True, citizen_id=citizen.id,
        )
        pending.complaint_id = "OBH-REVIEW-DEMO"
        capture_case, _ = create_anonymous(
            db, "Fictional case for extension capture", "Fictional case that receives browser-extension evidence.",
            True, citizen_id=citizen.id,
        )
        capture_case.complaint_id = "OBH-EXTENSION-DEMO"
        db.get(CaseAccess, capture_case.id).passphrase_hash = hash_secret("six fictional words for extension tests")
        db.commit()
    fixture_path.write_text(json.dumps({
        "reviewer": {"email": "reviewer@example.test", "password": reviewer_password, "totp_secret": reviewer_totp},
        "administrator": {"email": "admin@example.test", "password": admin_password, "totp_secret": admin_totp},
    }), encoding="utf-8")
    try:
        uvicorn.run("app.main:app", host="127.0.0.1", port=8019, access_log=False)
    finally:
        fixture_path.unlink(missing_ok=True)


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(prefix="obhijoghub-web-") as temp:
        main(Path(temp))
