from io import BytesIO

from PIL import Image

from app.core.config import Settings, settings
from app.core.security import totp_code
from app.services.nid_ocr import _database_storage
from app.services.staff import create_staff


def test_frontend_origin_allowlist_is_exact_and_deduplicated(monkeypatch):
    monkeypatch.setenv("FRONTEND_ORIGIN", "http://localhost:5173/")
    monkeypatch.setenv(
        "FRONTEND_ORIGINS",
        "https://web-sigma-six-yaayevjq50.vercel.app, http://localhost:5173",
    )
    settings.cache_clear()
    assert settings().allowed_frontend_origins() == [
        "http://localhost:5173",
        "https://web-sigma-six-yaayevjq50.vercel.app",
    ]
    settings.cache_clear()


def test_provider_database_url_uses_psycopg3(monkeypatch):
    monkeypatch.setenv(
        "DATABASE_URL",
        "postgresql://user:password@database.example.test/app",
    )
    settings.cache_clear()
    assert settings().database_url == (
        "postgresql+psycopg://user:password@database.example.test/app"
    )
    settings.cache_clear()


def test_identity_documents_default_to_database_storage(monkeypatch):
    monkeypatch.delenv("IDENTITY_DOCUMENT_STORAGE_MODE", raising=False)
    assert Settings(_env_file=None).identity_document_storage_mode == "database"


def test_vercel_forces_database_identity_storage(monkeypatch):
    monkeypatch.setenv("VERCEL", "1")
    monkeypatch.setenv("IDENTITY_DOCUMENT_STORAGE_MODE", "file")
    settings.cache_clear()
    assert _database_storage() is True
    settings.cache_clear()


def test_deployed_frontend_cors_preflight(http_client):
    client, _ = http_client
    origin = "https://web-sigma-six-yaayevjq50.vercel.app"
    response = client.options(
        "/api/v1/citizens/register",
        headers={
            "Origin": origin,
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert response.status_code == 200, response.text
    assert response.headers["access-control-allow-origin"] == origin


def test_anonymous_http_boundary(http_client):
    client, _ = http_client
    response = client.post(
        "/api/v1/cases/anonymous",
        json={
            "title": "Online threat",
            "description": "A threatening message was sent online.",
            "targeted_person": True,
            "safety_signals": ["threat_to_life"],
        },
    )
    assert response.status_code == 201, response.text
    created = response.json()
    assert len(created["passphrase"].split()) == 6
    assert (
        client.post(
            "/api/v1/cases/track", json={"complaint_id": created["complaint_id"]}
        ).status_code
        == 422
    )
    track = client.post(
        "/api/v1/cases/track",
        json={"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]},
    )
    assert track.status_code == 200, track.text
    assert track.json()["severity"] == "Critical"
    assert track.json()["status"] == "Submitted"


def test_staff_http_role_boundary(http_client):
    client, sessions = http_client
    with sessions() as db:
        admin, secret = create_staff(
            db, "admin@example.test", "correct horse battery staple", "administrator"
        )
    assert (
        client.post(
            "/api/v1/staff/users",
            json={
                "email": "officer@example.test",
                "password": "long secure password",
                "role": "officer",
            },
        ).status_code
        == 401
    )
    login = client.post(
        "/api/v1/staff/login",
        json={
            "email": admin.email,
            "password": "correct horse battery staple",
            "totp_code": totp_code(secret),
        },
    )
    assert login.status_code == 200, login.text
    headers = {"Authorization": f"Bearer {login.json()['token']}"}
    assert client.get("/api/v1/staff/me", headers=headers).json()["role"] == "administrator"
    assert client.get("/api/v1/review/queue", headers=headers).status_code == 200
    assert client.get("/api/v1/review/queue").status_code == 401
    assert client.get("/api/v1/police/queue", headers=headers).status_code == 403


def test_evidence_requires_approval_and_case_access(http_client, monkeypatch, tmp_path):
    client, _ = http_client
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    created = client.post(
        "/api/v1/cases/anonymous",
        json={
            "title": "Online threat",
            "description": "A threatening message was sent online.",
            "targeted_person": True,
        },
    ).json()
    buffer = BytesIO()
    Image.new("RGB", (2, 2), "teal").save(buffer, format="PNG")
    content = buffer.getvalue()
    fields = {"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]}
    denied = client.post(
        "/api/v1/evidence/upload",
        data={**fields, "approved": "false"},
        files={"file": ("capture.png", content, "image/png")},
    )
    assert denied.status_code == 400
    sealed = client.post(
        "/api/v1/evidence/upload",
        data={**fields, "approved": "true"},
        files={"file": ("capture.png", content, "image/png")},
    )
    assert sealed.status_code == 201, sealed.text
    evidence_id = sealed.json()["evidence_id"]
    assert sealed.json()["timestamp_status"].startswith("local timestamp")
    wrong = client.post(
        f"/api/v1/evidence/{evidence_id}/download",
        json={"complaint_id": fields["complaint_id"], "passphrase": "wrong words"},
    )
    assert wrong.status_code == 401
    valid = client.post(f"/api/v1/evidence/{evidence_id}/download", json=fields)
    assert valid.status_code == 200 and valid.content == content


def _anonymous_case(client):
    return client.post(
        "/api/v1/cases/anonymous",
        json={
            "title": "Online threat",
            "description": "A threatening message was sent online.",
            "targeted_person": True,
        },
    ).json()


def _case_id(sessions, complaint_id):
    from sqlalchemy import select

    from app.models import Case

    with sessions() as db:
        return db.scalar(select(Case.id).where(Case.complaint_id == complaint_id))


def _staff_headers(client, sessions, email, role):
    with sessions() as db:
        _, secret = create_staff(db, email, "correct horse battery staple", role)
    login = client.post(
        "/api/v1/staff/login",
        json={
            "email": email,
            "password": "correct horse battery staple",
            "totp_code": totp_code(secret),
        },
    )
    assert login.status_code == 200, login.text
    return {"Authorization": f"Bearer {login.json()['token']}"}


def test_evidence_upload_is_idempotent_and_rejects_empty(http_client, monkeypatch, tmp_path):
    client, _ = http_client
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    created = _anonymous_case(client)
    creds = {"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]}
    fields = {**creds, "approved": "true"}
    buffer = BytesIO()
    Image.new("RGB", (2, 2), "teal").save(buffer, format="PNG")
    content = buffer.getvalue()
    first = client.post(
        "/api/v1/evidence/upload", data=fields, files={"file": ("a.png", content, "image/png")}
    )
    second = client.post(
        "/api/v1/evidence/upload", data=fields, files={"file": ("b.png", content, "image/png")}
    )
    assert first.status_code == 201 and first.json()["duplicate"] is False
    assert second.status_code == 200 and second.json()["duplicate"] is True
    assert second.json()["evidence_id"] == first.json()["evidence_id"]
    assert first.json()["malware_scan_status"].startswith("not scanned")
    empty = client.post(
        "/api/v1/evidence/upload", data=fields, files={"file": ("e.png", b"", "image/png")}
    )
    assert empty.status_code == 400
    certificate = client.post("/api/v1/evidence/certificate", json=creds)
    assert len(certificate.json()["items"]) == 1


def test_notifications_mark_read_is_idempotent(http_client):
    client, sessions = http_client
    created = _anonymous_case(client)
    creds = {"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]}
    headers = _staff_headers(client, sessions, "reviewer@example.test", "reviewer")
    case_id = _case_id(sessions, created["complaint_id"])
    message = client.post(
        f"/api/v1/review/cases/{case_id}/messages",
        headers=headers,
        json={"body": "Can you share more context?"},
    )
    assert message.status_code == 201
    unread = client.post("/api/v1/cases/notifications", json=creds).json()["items"]
    assert unread and not unread[0]["read"]
    marked = client.post("/api/v1/cases/notifications/read", json=creds)
    assert marked.json()["marked_read"] == 1
    again = client.post("/api/v1/cases/notifications/read", json=creds)
    assert again.json()["marked_read"] == 0
    items = client.post("/api/v1/cases/notifications", json=creds).json()["items"]
    assert all(item["read"] for item in items)
    wrong = {**creds, "passphrase": "wrong words wrong words"}
    assert client.post("/api/v1/cases/notifications/read", json=wrong).status_code == 401


def test_review_ai_and_police_status_role_boundaries(http_client):
    client, sessions = http_client
    reviewer = _staff_headers(client, sessions, "reviewer@example.test", "reviewer")
    officer = _staff_headers(client, sessions, "officer@example.test", "officer")
    status = client.get("/api/v1/review/ml/status", headers=reviewer)
    assert status.status_code == 200
    assert status.json()["configured"] is False and status.json()["decisional"] is False
    assert client.get("/api/v1/review/ml/status", headers=officer).status_code == 403
    assert client.get("/api/v1/review/ml/status").status_code == 401
    case_id = _case_id(sessions, _anonymous_case(client)["complaint_id"])
    analyze = client.post(f"/api/v1/review/cases/{case_id}/analyze", headers=reviewer)
    assert analyze.status_code == 503
    missing = client.post(
        f"/api/v1/review/cases/{case_id}/predictions/not-a-prediction/review",
        headers=reviewer,
        json={"state": "confirmed"},
    )
    assert missing.status_code == 404
    invalid = client.post(
        f"/api/v1/review/cases/{case_id}/predictions/x/review",
        headers=reviewer,
        json={"state": "auto-decide"},
    )
    assert invalid.status_code == 422
    pilot = client.get("/api/v1/police/status", headers=officer).json()
    assert pilot["pilot_enabled"] is False and pilot["available_to_you"] is False
    assert client.get("/api/v1/police/status").status_code == 401
    disabled = client.get("/api/v1/police/queue", headers=officer)
    assert disabled.status_code == 503 and "disabled" in disabled.json()["detail"]
    assert client.get("/api/v1/police/queue", headers=reviewer).status_code == 403


def test_witness_invitation_gives_neutral_guidance(http_client):
    from app.models import CitizenUser
    from app.services.cases import create_anonymous
    from app.services.witnesses import invite

    client, sessions = http_client
    with sessions() as db:
        citizen = CitizenUser(email="citizen@example.test", password_hash="x")
        db.add(citizen)
        db.commit()
        case, _ = create_anonymous(
            db, "Online threat", "A threat was sent to me online.", True, citizen_id=citizen.id
        )
        _, raw = invite(db, case, citizen, "Classmate", "Friend")
    view = client.post("/api/v1/witness/invitation", json={"token": raw})
    assert view.status_code == 200
    assert "not being asked to support any outcome" in view.json()["guidance"]
    statement = {"token": raw, "statement": "I saw the message myself.", "truth_attested": True}
    assert client.post("/api/v1/witness/statement", json=statement).status_code == 201
    assert client.post("/api/v1/witness/statement", json=statement).status_code == 400
    bad = client.post("/api/v1/witness/invitation", json={"token": "x" * 40})
    assert bad.status_code == 404
