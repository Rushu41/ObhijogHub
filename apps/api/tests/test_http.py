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
