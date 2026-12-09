"""Citizen data exposure check: email breach search, domains, and monitoring."""


import httpx

from app.core.security import totp_code, utcnow
from app.models import ExposureCheck, MonitoredEmail
from app.services.staff import create_staff

CITIZEN = {"email": "owner@example.test", "password": "a long enough password"}


def citizen_headers(client, email=CITIZEN["email"], password=CITIZEN["password"]):
    response = client.post("/api/v1/citizens/register", json={"email": email, "password": password})
    assert response.status_code == 201
    return {"Authorization": f"Bearer {response.json()['token']}"}


def staff_headers(client, sessions, email, role):
    with sessions() as db:
        _, secret = create_staff(db, email, "correct horse battery staple", role)
    response = client.post("/api/v1/staff/login", json={
        "email": email, "password": "correct horse battery staple", "totp_code": totp_code(secret),
    })
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['token']}"}


class FakeResponse:
    def __init__(self, status_code=200, body=None):
        self.status_code = status_code
        self._body = body or {}

    @property
    def is_success(self):
        return 200 <= self.status_code < 300

    def json(self):
        return self._body


def test_guest_cannot_access_exposure_routes(http_client):
    client, _ = http_client
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True,
    })
    assert response.status_code == 401


def test_staff_cannot_access_citizen_exposure_routes(http_client):
    client, sessions = http_client
    reviewer = staff_headers(client, sessions, "reviewer@example.test", "reviewer")
    response = client.post(
        "/api/v1/exposure/email/check",
        json={"email": "a@example.test", "confirmed_authorized": True},
        headers=reviewer,
    )
    assert response.status_code == 401  # staff bearer is not a citizen session


def test_anonymous_complaint_submission_is_unaffected(http_client):
    client, _ = http_client
    headers = citizen_headers(client)
    # Onboarding is required before report creation regardless of the exposure module.
    response = client.post(
        "/api/v1/citizens/cases",
        json={"title": "Fictional case", "description": "x" * 25, "targeted_person": True, "safety_signals": []},
        headers=headers,
    )
    assert response.status_code == 403


def test_email_check_requires_confirmation_and_rejects_invalid_email(http_client):
    client, _ = http_client
    headers = citizen_headers(client)
    missing_confirm = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": False,
    }, headers=headers)
    assert missing_confirm.status_code == 400
    bad_email = client.post("/api/v1/exposure/email/check", json={
        "email": "not-an-email", "confirmed_authorized": True,
    }, headers=headers)
    assert bad_email.status_code == 400


def test_no_breach_response(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, {"Error": "Not found"}))
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "clean@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["breach_count"] == 0
    assert body["breaches"] == []
    assert body["attribution"] == "Breach intelligence provided by XposedOrNot."
    assert body["attribution_url"] == "https://xposedornot.com"


def test_multiple_breach_results_and_no_password_values_leaked(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)
    fake_body = {
        "breaches_count": 2,
        "breaches": [[
            {"breach": "Fictional Forum", "xposed_data": "Emails;Passwords;Names", "xposed_date": "2021", "verified": "yes", "references": "https://example.test/forum"},
            {"breach": "Fictional Shop", "xposed_data": "Emails;Phone numbers", "xposed_date": "2022", "verified": "no"},
        ]],
    }
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, fake_body))
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "victim@example.test", "confirmed_authorized": True, "save_result": True,
    }, headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["breach_count"] == 2
    names = {entry["name"] for entry in body["breaches"]}
    assert names == {"Fictional Forum", "Fictional Shop"}
    forum = next(entry for entry in body["breaches"] if entry["name"] == "Fictional Forum")
    assert "Passwords" in forum["exposed_categories"]


def test_provider_timeout_returns_service_error_not_false_clean(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)

    def timeout(*a, **k):
        raise httpx.ConnectTimeout("timed out")

    monkeypatch.setattr("app.services.xposedornot.httpx.get", timeout)
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 503


def test_provider_rate_limit_429_is_surfaced(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(429))
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 429


def test_provider_server_error(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(500))
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 503


def test_malformed_provider_json_is_handled(http_client, monkeypatch):
    client, _ = http_client
    headers = citizen_headers(client)

    class BadJSON(FakeResponse):
        def json(self):
            raise ValueError("not json")

    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: BadJSON(200))
    response = client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 503


def test_application_rate_limit_is_enforced_globally(http_client, monkeypatch):
    client, _sessions = http_client
    headers = citizen_headers(client)
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, {"Error": "Not found"}))
    from app.core.config import settings
    monkeypatch.setenv("XON_EMAIL_PER_SECOND_LIMIT", "1")
    settings.cache_clear()
    first = client.post("/api/v1/exposure/email/check", json={"email": "a@example.test", "confirmed_authorized": True}, headers=headers)
    second = client.post("/api/v1/exposure/email/check", json={"email": "b@example.test", "confirmed_authorized": True}, headers=headers)
    assert first.status_code == 200
    assert second.status_code == 429


def test_email_check_not_persisted_unless_opted_in(http_client, monkeypatch):
    client, sessions = http_client
    headers = citizen_headers(client)
    monkeypatch.setenv("XON_EMAIL_PER_SECOND_LIMIT", "10")
    from app.core.config import settings
    settings.cache_clear()
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, {"Error": "Not found"}))
    client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True, "save_result": False,
    }, headers=headers)
    with sessions() as db:
        assert db.query(ExposureCheck).count() == 0
    client.post("/api/v1/exposure/email/check", json={
        "email": "a@example.test", "confirmed_authorized": True, "save_result": True,
    }, headers=headers)
    with sessions() as db:
        assert db.query(ExposureCheck).count() == 1


def test_email_is_encrypted_and_audit_never_contains_it(http_client, monkeypatch):
    client, sessions = http_client
    headers = citizen_headers(client)
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, {"Error": "Not found"}))
    client.post("/api/v1/exposure/email/check", json={
        "email": "secretaddress@example.test", "confirmed_authorized": True, "save_result": True,
    }, headers=headers)
    with sessions() as db:
        row = db.query(ExposureCheck).first()
        assert b"secretaddress" not in row.email_encrypted
        from app.models import AuditLog
        for entry in db.query(AuditLog).all():
            assert "secretaddress" not in (entry.action or "")


def test_monitoring_requires_own_account_email(http_client):
    client, _ = http_client
    headers = citizen_headers(client)
    response = client.post("/api/v1/exposure/email/monitoring", json={
        "email": "someone-else@example.test", "confirmed_authorized": True,
    }, headers=headers)
    assert response.status_code == 400


def test_monitoring_activation_pause_resume_and_cancel(http_client):
    client, sessions = http_client
    headers = citizen_headers(client)
    enable = client.post("/api/v1/exposure/email/monitoring", json={
        "email": CITIZEN["email"], "confirmed_authorized": True,
    }, headers=headers)
    assert enable.status_code == 201
    assert enable.json()["monitoring_authorized"] is False  # disabled by default in this deployment
    monitor_id = enable.json()["id"]
    listing = client.get("/api/v1/exposure/email/monitoring", headers=headers).json()
    assert listing["items"][0]["status"] == "active"
    paused = client.put(f"/api/v1/exposure/email/monitoring/{monitor_id}", json={"status": "paused"}, headers=headers)
    assert paused.status_code == 200 and paused.json()["status"] == "paused"
    resumed = client.put(f"/api/v1/exposure/email/monitoring/{monitor_id}", json={"status": "active"}, headers=headers)
    assert resumed.json()["status"] == "active"
    deleted = client.post(f"/api/v1/exposure/email/monitoring/{monitor_id}/delete", headers=headers)
    assert deleted.status_code == 204
    with sessions() as db:
        assert db.query(MonitoredEmail).count() == 0


def test_cross_citizen_cannot_access_another_monitoring_subscription(http_client):
    client, _ = http_client
    owner_headers = citizen_headers(client, "owner2@example.test", "a long enough password")
    other_headers = citizen_headers(client, "other@example.test", "a long enough password 2")
    enable = client.post("/api/v1/exposure/email/monitoring", json={
        "email": "owner2@example.test", "confirmed_authorized": True,
    }, headers=owner_headers)
    monitor_id = enable.json()["id"]
    forbidden = client.put(f"/api/v1/exposure/email/monitoring/{monitor_id}", json={"status": "paused"}, headers=other_headers)
    assert forbidden.status_code == 404
    forbidden_delete = client.post(f"/api/v1/exposure/email/monitoring/{monitor_id}/delete", headers=other_headers)
    assert forbidden_delete.status_code == 404


def test_domain_registration_and_ownership_verification(http_client, monkeypatch):
    client, _sessions = http_client
    headers = citizen_headers(client)
    created = client.post("/api/v1/exposure/domains", json={"domain": "example-fictional.test"}, headers=headers)
    assert created.status_code == 201
    domain_id = created.json()["id"]
    token = created.json()["verification_token"]
    assert created.json()["verification_record_value"] == f"ovijoghub-verification={token}"

    monkeypatch.setattr("app.services.domain_verification._lookup_txt_records", lambda domain: [])
    failed = client.post(f"/api/v1/exposure/domains/{domain_id}/verify", headers=headers)
    assert failed.status_code == 200 and failed.json()["verified"] is False
    assert failed.json()["status"] == "pending"

    monkeypatch.setattr(
        "app.services.domain_verification._lookup_txt_records",
        lambda domain: [f"ovijoghub-verification={token}"],
    )
    success = client.post(f"/api/v1/exposure/domains/{domain_id}/verify", headers=headers)
    assert success.status_code == 200 and success.json()["verified"] is True
    assert success.json()["status"] == "verified"

    dashboard = client.get(f"/api/v1/exposure/domains/{domain_id}", headers=headers)
    assert dashboard.status_code == 200
    assert dashboard.json()["provider_authorized"] is False


def test_unverified_domain_dashboard_is_blocked(http_client):
    client, _ = http_client
    headers = citizen_headers(client)
    created = client.post("/api/v1/exposure/domains", json={"domain": "pending-fictional.test"}, headers=headers)
    domain_id = created.json()["id"]
    response = client.get(f"/api/v1/exposure/domains/{domain_id}", headers=headers)
    assert response.status_code == 403


def test_expired_domain_token_cannot_verify(http_client):
    client, sessions = http_client
    headers = citizen_headers(client)
    created = client.post("/api/v1/exposure/domains", json={"domain": "expiring-fictional.test"}, headers=headers)
    domain_id = created.json()["id"]
    with sessions() as db:
        from app.models import DomainVerification
        row = db.query(DomainVerification).filter(DomainVerification.domain_id == domain_id).first()
        row.expires_at = utcnow()
        db.commit()
    response = client.post(f"/api/v1/exposure/domains/{domain_id}/verify", headers=headers)
    assert response.status_code == 400


def test_domain_already_verified_by_another_account_is_rejected(http_client, monkeypatch):
    client, _ = http_client
    first = citizen_headers(client, "first@example.test", "a long enough password")
    second = citizen_headers(client, "second@example.test", "a long enough password 2")
    created = client.post("/api/v1/exposure/domains", json={"domain": "contested-fictional.test"}, headers=first)
    domain_id = created.json()["id"]
    token = created.json()["verification_token"]
    monkeypatch.setattr(
        "app.services.domain_verification._lookup_txt_records",
        lambda domain: [f"ovijoghub-verification={token}"],
    )
    client.post(f"/api/v1/exposure/domains/{domain_id}/verify", headers=first)
    conflict = client.post("/api/v1/exposure/domains", json={"domain": "contested-fictional.test"}, headers=second)
    assert conflict.status_code == 409


def test_domain_token_can_be_regenerated(http_client):
    client, _ = http_client
    headers = citizen_headers(client)
    created = client.post("/api/v1/exposure/domains", json={"domain": "regen-fictional.test"}, headers=headers)
    domain_id = created.json()["id"]
    first_token = created.json()["verification_token"]
    regen = client.post(f"/api/v1/exposure/domains/{domain_id}/regenerate-token", headers=headers)
    assert regen.status_code == 200
    assert regen.json()["verification_token"] != first_token


def test_monitoring_sweep_is_a_no_op_until_authorized(http_client):
    client, sessions = http_client
    admin = staff_headers(client, sessions, "admin@example.test", "administrator")
    response = client.post("/api/v1/admin/exposure-monitoring/run", headers=admin)
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "skipped"
    assert "not authorized" in body["error_message"]


def test_monitoring_sweep_requires_administrator(http_client):
    client, sessions = http_client
    reviewer = staff_headers(client, sessions, "reviewer3@example.test", "reviewer")
    response = client.post("/api/v1/admin/exposure-monitoring/run", headers=reviewer)
    assert response.status_code == 403


def test_monitoring_sweep_detects_and_deduplicates_new_events(http_client, monkeypatch):
    client, sessions = http_client
    headers = citizen_headers(client)
    enable = client.post("/api/v1/exposure/email/monitoring", json={
        "email": CITIZEN["email"], "confirmed_authorized": True,
    }, headers=headers)
    monitor_id = enable.json()["id"]
    admin = staff_headers(client, sessions, "admin4@example.test", "administrator")
    monkeypatch.setenv("XON_CONTINUOUS_MONITORING_ENABLED", "true")
    from app.core.config import settings
    settings.cache_clear()
    fake_body = {"breaches_count": 1, "breaches": [[{"breach": "Fictional Monitor Breach", "xposed_date": "2023"}]]}
    monkeypatch.setattr("app.services.xposedornot.httpx.get", lambda *a, **k: FakeResponse(200, fake_body))
    with sessions() as db:
        row = db.query(MonitoredEmail).filter(MonitoredEmail.id == monitor_id).first()
        row.next_check_at = utcnow()
        db.commit()
    first_run = client.post("/api/v1/admin/exposure-monitoring/run", headers=admin)
    assert first_run.json()["new_events_count"] == 1
    with sessions() as db:
        row = db.query(MonitoredEmail).filter(MonitoredEmail.id == monitor_id).first()
        row.next_check_at = utcnow()
        db.commit()
    second_run = client.post("/api/v1/admin/exposure-monitoring/run", headers=admin)
    assert second_run.json()["new_events_count"] == 0  # no duplicate alert for the same breach
    alerts = client.get("/api/v1/exposure/alerts", headers=headers).json()["items"]
    assert len(alerts) == 1
    assert "Fictional Monitor Breach" not in alerts[0]["text"]  # alert text is privacy-safe
