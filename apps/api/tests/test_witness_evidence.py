"""Tests for witness evidence sealing, isolation, and limited ongoing case status."""

from datetime import timedelta
from io import BytesIO

from PIL import Image

from app.core.config import settings
from app.core.security import totp_code, utcnow
from app.models import Case, CitizenUser, Evidence, WitnessInvite
from app.services.audit import verify_chain
from app.services.cases import create_anonymous
from app.services.evidence import read_staff_derivative, read_verified, seal
from app.services.staff import create_staff
from app.services.witnesses import cancel_invite, invite
from app.services.workflow import add_note, review_case


def _png(color: str = "teal") -> bytes:
    buf = BytesIO()
    Image.new("RGB", (8, 8), color).save(buf, format="PNG")
    return buf.getvalue()


def test_witness_evidence_upload_isolation_and_integrity(http_client, monkeypatch, tmp_path):
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    client, sessions = http_client
    with sessions() as db:
        owner = CitizenUser(email="owner-wev@example.test", password_hash="x")
        db.add(owner)
        db.commit()
        case, passphrase = create_anonymous(
            db, "Harassment thread", "Public harassment messages were seen by two witnesses.", True,
            citizen_id=owner.id,
        )
        reviewer, reviewer_secret = create_staff(
            db, "rev-wev@example.test", "long secure password", "reviewer"
        )
        seal(db, case, "victim-only.png", "image/png", _png("navy"), True)
        inv_a, token_a = invite(db, case, owner, "Witness A", "Friend")
        inv_b, token_b = invite(db, case, owner, "Witness B", "Colleague")
        case_id, complaint_id = case.id, case.complaint_id
        inv_a_id = inv_a.id
        _ = (reviewer, inv_b)

    shot = _png("teal")
    # Unapproved upload is rejected.
    rejected = client.post(
        "/api/v1/witness/evidence",
        data={"token": token_a, "approved": "false"},
        files={"file": ("witness-shot.png", shot, "image/png")},
    )
    assert rejected.status_code == 400

    # Approved upload seals with uploader_role="witness" and returns SHA-256.
    uploaded = client.post(
        "/api/v1/witness/evidence",
        data={
            "token": token_a,
            "approved": "true",
            "source_url": "https://example.test/thread/1",
        },
        files={"file": ("witness-shot.png", shot, "image/png")},
    )
    assert uploaded.status_code == 201, uploaded.text
    body = uploaded.json()
    assert body["uploader_role"] == "witness"
    assert body["duplicate"] is False
    assert body["filename"] == "witness-shot.png"

    # Identical retry by the same witness is idempotent (200 duplicate=True).
    retry = client.post(
        "/api/v1/witness/evidence",
        data={"token": token_a, "approved": "true"},
        files={"file": ("witness-shot.png", shot, "image/png")},
    )
    assert retry.status_code == 200
    assert retry.json()["duplicate"] is True
    assert retry.json()["evidence_id"] == body["evidence_id"]

    # Another witness uploading the same bytes seals independently without leaking Witness A's file.
    other = client.post(
        "/api/v1/witness/evidence",
        data={"token": token_b, "approved": "true"},
        files={"file": ("other-witness.png", shot, "image/png")},
    )
    assert other.status_code == 201
    assert other.json()["evidence_id"] != body["evidence_id"]

    # Witness A's invitation view shows ONLY Witness A's evidence (never victim or Witness B).
    view_a = client.post("/api/v1/witness/invitation", json={"token": token_a})
    assert view_a.status_code == 200
    data_a = view_a.json()
    assert [item["filename"] for item in data_a["evidence"]] == ["witness-shot.png"]
    assert "victim-only.png" not in view_a.text
    assert "other-witness.png" not in view_a.text

    # Sealed bytes are encrypted at rest, verified on read, and sanitised copy works for staff.
    with sessions() as db:
        row = db.get(Evidence, body["evidence_id"])
        assert row is not None
        assert row.witness_invite_id == inv_a_id
        assert row.uploader_role == "witness"
        assert shot not in (tmp_path / row.storage_key).read_bytes()
        assert read_verified(db, row) == shot
        assert read_staff_derivative(db, row, "reviewer-id")
        assert verify_chain(db)

    # Victim certificate and reviewer evidence list expose uploader_role for all files.
    cert = client.post(
        "/api/v1/evidence/certificate",
        json={"complaint_id": complaint_id, "passphrase": passphrase},
    )
    assert cert.status_code == 200
    roles_by_name = {i["filename"]: i["uploader_role"] for i in cert.json()["items"]}
    assert roles_by_name == {
        "victim-only.png": "victim",
        "witness-shot.png": "witness",
        "other-witness.png": "witness",
    }

    login = client.post(
        "/api/v1/staff/login",
        json={
            "email": "rev-wev@example.test",
            "password": "long secure password",
            "totp_code": totp_code(reviewer_secret),
        },
    )
    headers = {"Authorization": f"Bearer {login.json()['token']}"}
    rev_list = client.get(f"/api/v1/review/cases/{case_id}/evidence", headers=headers)
    assert rev_list.status_code == 200
    assert {i["filename"]: i["uploader_role"] for i in rev_list.json()["items"]} == roles_by_name


def test_witness_limited_ongoing_status_and_closed_or_cancelled_guards(
    http_client, monkeypatch, tmp_path
):
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    client, sessions = http_client
    secret_note = "CONFIDENTIAL INTERNAL REVIEW NOTE DO NOT LEAK"
    secret_desc = "Detailed private victim narrative that witnesses should not read."
    with sessions() as db:
        owner = CitizenUser(email="private-owner@example.test", password_hash="x")
        db.add(owner)
        db.commit()
        case, _ = create_anonymous(
            db, "Online threat case", secret_desc, True, citizen_id=owner.id
        )
        reviewer, _ = create_staff(
            db, "rev-status@example.test", "long secure password", "reviewer"
        )
        submitted_inv, submitted_token = invite(db, case, owner, "Witness 1", "Classmate")
        expired_inv, expired_token = invite(db, case, owner, "Witness 2", "Friend")
        cancelled_inv, cancelled_token = invite(db, case, owner, "Witness 3", "Neighbour")
        expired_inv.expires_at = utcnow() - timedelta(days=1)
        cancel_invite(db, cancelled_inv, owner)
        case_id, submitted_id, reviewer_id = case.id, submitted_inv.id, reviewer.id

    # Expired unused & cancelled invitations are blocked from both view and upload.
    for bad_token in (expired_token, cancelled_token):
        assert client.post("/api/v1/witness/invitation", json={"token": bad_token}).status_code == 404
        res = client.post(
            "/api/v1/witness/evidence",
            data={"token": bad_token, "approved": "true"},
            files={"file": ("shot.png", _png(), "image/png")},
        )
        assert res.status_code == 404

    # Witness submits statement while case is Submitted.
    initial = client.post("/api/v1/witness/invitation", json={"token": submitted_token})
    assert initial.status_code == 200
    assert initial.json()["case_status"] == "Submitted"
    assert initial.json()["can_upload_evidence"] is True

    stmt = client.post(
        "/api/v1/witness/statement",
        json={
            "token": submitted_token,
            "statement": "I personally saw the abusive comments posted on the page.",
            "truth_attested": True,
        },
    )
    assert stmt.status_code == 201

    # Case advances to Reviewed with an internal note, and the original 14-day invite window passes.
    with sessions() as db:
        case = db.get(Case, case_id)
        rev = db.get(type(reviewer), reviewer_id)
        review_case(db, case, rev, "High", None, "Confirmed abusive threat")
        add_note(db, case, rev, secret_note)
        inv = db.get(WitnessInvite, submitted_id)
        inv.expires_at = utcnow() - timedelta(days=3)
        db.commit()

    # Submitted witness can still view updated limited case status without leaking private data.
    updated = client.post("/api/v1/witness/invitation", json={"token": submitted_token})
    assert updated.status_code == 200
    payload = updated.json()
    assert payload["status"] == "submitted"
    assert payload["case_status"] == "Reviewed"
    assert payload["case_updated_at"] is not None
    assert secret_note not in updated.text
    assert secret_desc not in updated.text
    assert "private-owner@example.test" not in updated.text

    # Once case is Closed, witness can still see Closed status, but cannot upload new evidence.
    with sessions() as db:
        case = db.get(Case, case_id)
        case.status = "Closed"
        db.commit()

    closed_view = client.post("/api/v1/witness/invitation", json={"token": submitted_token})
    assert closed_view.status_code == 200
    assert closed_view.json()["case_status"] == "Closed"
    assert closed_view.json()["can_upload_evidence"] is False

    blocked_upload = client.post(
        "/api/v1/witness/evidence",
        data={"token": submitted_token, "approved": "true"},
        files={"file": ("late.png", _png(), "image/png")},
    )
    assert blocked_upload.status_code == 400
    assert "closed" in blocked_upload.json()["detail"].lower()
