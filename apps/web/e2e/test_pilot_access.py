"""Real HTTP authorization and consent checks for the optional police pilot.

Run from the repository root with:
    .venv/Scripts/python.exe -m pytest -q apps/web/e2e/test_pilot_access.py
"""

import base64
import sys
from io import BytesIO
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "api"))

import app.models
from app.core.config import settings
from app.core.security import totp_code, utcnow
from app.db.base import Base
from app.db.session import get_db
from app.main import app as fastapi_app
from app.models import AuditLog, IdentityDisclosure, StaffUnit, WitnessInvite
from app.services.cases import create_anonymous
from app.services.citizens import register
from app.services.consent import grant, revoke
from app.services.evidence import seal
from app.services.identity import begin_otp, upgrade, verify_otp
from app.services.staff import create_staff
from app.services.witnesses import invite


@pytest.fixture
def pilot(monkeypatch, tmp_path):
    for name, key in (
        ("IDENTITY_KEY_BASE64", b"i" * 32),
        ("EVIDENCE_KEY_BASE64", b"e" * 32),
        ("PHONE_HMAC_KEY_BASE64", b"h" * 32),
    ):
        monkeypatch.setenv(name, base64.b64encode(key).decode())
    monkeypatch.setenv("POLICE_PILOT_ENABLED", "true")
    monkeypatch.setenv("DEV_OTP_ENABLED", "true")
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("REQUIRE_CITIZEN_LOGIN", "false")
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path / "evidence"))
    settings.cache_clear()

    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)

    def override_db():
        with sessions() as db:
            yield db

    fastapi_app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(fastapi_app) as client:
            yield client, sessions, tmp_path
    finally:
        fastapi_app.dependency_overrides.clear()
        settings.cache_clear()
        engine.dispose()


def _login(client, email, secret):
    response = client.post(
        "/api/v1/staff/login",
        json={
            "email": email,
            "password": "correct horse battery staple",
            "totp_code": totp_code(secret),
        },
    )
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['token']}"}


def test_assigned_officer_evidence_access_and_integrity(pilot):
    client, sessions, tmp_path = pilot
    with sessions() as db:
        unit = StaffUnit(name="Configured test pilot", pilot_enabled=True)
        other_unit = StaffUnit(name="Other test unit", pilot_enabled=True)
        db.add_all([unit, other_unit])
        db.commit()
        assigned, assigned_secret = create_staff(
            db,
            "assigned@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        _, peer_secret = create_staff(
            db,
            "peer@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        _, outsider_secret = create_staff(
            db,
            "outsider@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=other_unit.id,
        )
        _, reviewer_secret = create_staff(
            db, "reviewer@example.test", "correct horse battery staple", "reviewer"
        )
        case, _ = create_anonymous(
            db, "Online threat", "A repeated online threat was sent.", True
        )
        case.routed_unit_id = unit.id
        case.assigned_staff_id = assigned.id
        case.status = "Claimed"
        db.commit()
        buffer = BytesIO()
        Image.new("RGB", (2, 2), "teal").save(buffer, format="PNG")
        evidence = seal(db, case, "capture.png", "image/png", buffer.getvalue(), True)
        case_id, evidence_id, derivative_key = (
            case.id,
            evidence.id,
            evidence.derivative_storage_key,
        )

    assigned_headers = _login(client, "assigned@example.test", assigned_secret)
    peers = [
        _login(client, "peer@example.test", peer_secret),
        _login(client, "outsider@example.test", outsider_secret),
    ]
    reviewer_headers = _login(client, "reviewer@example.test", reviewer_secret)
    base = f"/api/v1/police/cases/{case_id}"
    reveal = f"{base}/evidence/{evidence_id}/reveal"

    assert client.get(f"{base}/evidence").status_code == 401
    for headers in [*peers, reviewer_headers]:
        assert client.get(f"{base}/evidence", headers=headers).status_code == 403
        assert client.post(reveal, headers=headers).status_code == 403
        assert client.get(f"{base}/witnesses", headers=headers).status_code == 403
        assert (
            client.post(
                f"{base}/witnesses/unknown/contact", headers=headers
            ).status_code
            == 403
        )

    listing = client.get(f"{base}/evidence", headers=assigned_headers)
    assert listing.status_code == 200
    assert listing.json()["items"] == [
        {
            "id": evidence_id,
            "filename": "capture.png",
            "sha256": evidence.sha256,
            "uploader_role": "victim",
            "derivative_available": True,
            "forensics_available": True,
        }
    ]
    shown = client.post(reveal, headers=assigned_headers)
    assert shown.status_code == 200
    assert shown.headers["content-type"] == "image/png"
    assert shown.headers["cache-control"] == "no-store"
    with Image.open(BytesIO(shown.content)) as image:
        assert image.format == "PNG"

    (tmp_path / "evidence" / derivative_key).write_bytes(b"tampered")
    broken = client.post(reveal, headers=assigned_headers)
    assert broken.status_code == 409
    assert broken.headers["content-type"].startswith("application/json")
    assert b"tampered" not in broken.content


def test_identity_disclosure_requires_active_case_specific_consent(pilot):
    client, sessions, _ = pilot
    with sessions() as db:
        unit = StaffUnit(name="Configured test pilot", pilot_enabled=True)
        db.add(unit)
        db.commit()
        officer, officer_secret = create_staff(
            db,
            "officer@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        _, peer_secret = create_staff(
            db,
            "peer@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        case, _ = create_anonymous(
            db, "Online threat", "A repeated online threat was sent.", True
        )
        challenge, code = begin_otp(db, case, "01712345678")
        assert verify_otp(db, case, challenge.id, code)
        upgrade(db, case, challenge.id, 2, None, None)
        case.routed_unit_id = unit.id
        case.assigned_staff_id = officer.id
        case.status = "Claimed"
        db.commit()
        case_id, officer_id = case.id, officer.id

    officer_headers = _login(client, "officer@example.test", officer_secret)
    peer_headers = _login(client, "peer@example.test", peer_secret)
    endpoint = f"/api/v1/police/cases/{case_id}/identity"
    assert client.post(endpoint).status_code == 401
    assert client.post(endpoint, headers=officer_headers).status_code == 403

    with sessions() as db:
        consent = grant(
            db,
            db.get(app.models.Case, case_id),
            officer_id,
            "Contact for this case",
            "phone",
        )
        consent_id = consent.id
    assert client.post(endpoint, headers=peer_headers).status_code == 403
    allowed = client.post(endpoint, headers=officer_headers)
    assert allowed.status_code == 200
    assert allowed.json() == {"phone": "+8801712345678"}
    with sessions() as db:
        disclosures = db.scalars(select(IdentityDisclosure)).all()
        assert len(disclosures) == 1
        assert disclosures[0].staff_id == officer_id
        assert disclosures[0].consent_id == consent_id
        revoke(db, db.get(app.models.Case, case_id), consent_id)
    assert client.post(endpoint, headers=officer_headers).status_code == 403


def test_witness_contact_needs_submission_consent_and_assignment(pilot):
    client, sessions, _ = pilot
    with sessions() as db:
        unit = StaffUnit(name="Configured test pilot", pilot_enabled=True)
        db.add(unit)
        db.commit()
        officer, officer_secret = create_staff(
            db,
            "officer@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        _, peer_secret = create_staff(
            db,
            "peer@example.test",
            "correct horse battery staple",
            "officer",
            unit_id=unit.id,
        )
        owner, owner_token = register(
            db, "owner@example.test", "owner safe password 123"
        )
        owner.onboarding_completed_at = utcnow()
        db.commit()
        case, _ = create_anonymous(
            db,
            "Witnessed abuse",
            "A witness saw the abusive messages online.",
            True,
            citizen_id=owner.id,
        )
        case.routed_unit_id = unit.id
        case.assigned_staff_id = officer.id
        case.status = "Claimed"
        db.commit()
        private, private_token = invite(
            db, case, owner, "First witness", "Saw the post"
        )
        consented, consented_token = invite(
            db, case, owner, "Second witness", "Saw the post"
        )
        case_id, complaint_id = case.id, case.complaint_id
        private_id, consented_id = private.id, consented.id

    officer_headers = _login(client, "officer@example.test", officer_secret)
    peer_headers = _login(client, "peer@example.test", peer_secret)
    base = f"/api/v1/police/cases/{case_id}/witnesses"
    private_contact = f"{base}/{private_id}/contact"
    consented_contact = f"{base}/{consented_id}/contact"
    statement = "I personally saw the abusive post and recorded when it appeared."
    private_phone = "01712345678"
    consented_phone = "01787654321"

    for token, phone, consent in (
        (private_token, private_phone, False),
        (consented_token, consented_phone, True),
    ):
        response = client.post(
            "/api/v1/witness/statement",
            json={
                "token": token,
                "statement": statement,
                "contact": phone,
                "contact_consent": consent,
                "truth_attested": True,
            },
        )
        assert response.status_code == 201, response.text
        assert response.json() == {
            "submitted": True,
            "contact_consent": consent,
            "truth_attested": True,
        }

    assert client.get(base).status_code == 401
    assert client.get(base, headers=peer_headers).status_code == 403
    assert client.post(private_contact, headers=peer_headers).status_code == 403
    assert client.post(consented_contact, headers=peer_headers).status_code == 403

    listing = client.get(base, headers=officer_headers)
    assert listing.status_code == 200
    assert {item["id"] for item in listing.json()["items"]} == {
        private_id,
        consented_id,
    }
    assert all(item["statement"] == statement for item in listing.json()["items"])
    assert private_phone not in listing.text
    assert consented_phone not in listing.text
    assert private_token not in listing.text
    assert consented_token not in listing.text
    assert client.post(private_contact, headers=officer_headers).status_code == 403

    owner_listing = client.get(
        f"/api/v1/citizens/cases/{complaint_id}/witnesses",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert owner_listing.status_code == 200
    assert {item["status"] for item in owner_listing.json()["items"]} == {"submitted"}
    assert statement not in owner_listing.text
    assert private_phone not in owner_listing.text
    assert consented_phone not in owner_listing.text

    revealed = client.post(consented_contact, headers=officer_headers)
    assert revealed.status_code == 200
    assert revealed.json() == {"contact": consented_phone, "consent": True}
    with sessions() as db:
        assert db.get(WitnessInvite, private_id).officer_contacted_at is None
        assert db.get(WitnessInvite, consented_id).officer_contacted_at is not None
        reveals = db.scalars(
            select(AuditLog).where(AuditLog.action == "witness.contact_revealed")
        ).all()
        assert len(reveals) == 1
        assert reveals[0].entity_id == consented_id
        assert reveals[0].actor_id == officer.id
