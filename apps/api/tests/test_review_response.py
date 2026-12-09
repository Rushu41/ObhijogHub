"""Sensitive staff-only response clock and escalation paths."""

from datetime import timedelta

from sqlalchemy import func, select

from app.core.security import totp_code, utcnow
from app.models import AuditLog, Case, ReviewEscalation, ReviewResponseTargetChange
from app.services.staff import create_staff


def staff_headers(client, sessions, email: str, role: str) -> dict[str, str]:
    with sessions() as db:
        _, secret = create_staff(db, email, "correct horse battery staple", role)
    response = client.post("/api/v1/staff/login", json={
        "email": email, "password": "correct horse battery staple", "totp_code": totp_code(secret),
    })
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['token']}"}


def test_review_deadline_requires_admin_and_escalates_once(http_client):
    client, sessions = http_client
    admin = staff_headers(client, sessions, "admin@example.test", "administrator")
    reviewer = staff_headers(client, sessions, "reviewer@example.test", "reviewer")
    old = utcnow() - timedelta(hours=2)
    with sessions() as db:
        case = Case(
            complaint_id="OBH-REVIEW-CLOCK", title="Fictional report", description="Fictional text",
            severity="Critical", created_at=old, review_clock_started_at=old,
        )
        db.add(case)
        db.commit()
        case_id = case.id

    target_url = "/api/v1/admin/review-response-targets/Critical"
    preflight = client.options(target_url, headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "PUT",
    })
    assert preflight.status_code == 200
    assert "PUT" in preflight.headers["access-control-allow-methods"]
    assert client.get("/api/v1/admin/review-response-targets").status_code == 401
    assert client.get("/api/v1/admin/review-response-targets", headers=reviewer).status_code == 403
    assert client.put(target_url, headers=reviewer, json={"minutes": 60, "reason": "Demo target"}).status_code == 403
    assert client.put(target_url, headers=admin, json={"minutes": 1, "reason": "Too short for policy"}).status_code == 422
    assert client.put(target_url, headers=admin, json={"minutes": 60, "reason": "          "}).status_code == 400
    assert client.put(target_url, headers=admin, json={"minutes": 60, "reason": "Initial fictional target"}).status_code == 200

    queue = client.get("/api/v1/review/queue", headers=reviewer).json()["items"]
    assert queue[0]["review_overdue"] is True
    assert queue[0]["review_due_at"] is not None
    assert queue[0]["review_escalated_at"] is None
    assert "nid" not in str(queue[0]).lower()
    assert client.post("/api/v1/admin/review-escalations/run", headers=reviewer).status_code == 403
    first = client.post("/api/v1/admin/review-escalations/run", headers=admin)
    second = client.post("/api/v1/admin/review-escalations/run", headers=admin)
    assert first.json() == {"overdue": 1, "newly_escalated": 1}
    assert second.json() == {"overdue": 1, "newly_escalated": 0}
    assert client.get(f"/api/v1/review/cases/{case_id}", headers=reviewer).json()["review_escalated_at"]

    with sessions() as db:
        assert db.scalar(select(func.count()).select_from(ReviewEscalation)) == 1
        assert db.scalar(select(func.count()).select_from(AuditLog).where(AuditLog.action == "case.review_escalated")) == 1
        assert db.scalar(select(func.count()).select_from(ReviewResponseTargetChange)) == 1
        case = db.get(Case, case_id)
        case.status = "Reviewed"
        db.commit()
    assert client.get(f"/api/v1/review/cases/{case_id}", headers=reviewer).json()["review_due_at"] is None
    assert client.post("/api/v1/admin/review-escalations/run", headers=admin).json()["overdue"] == 0


def test_unconfigured_and_reopened_case_gets_new_clock(http_client):
    client, sessions = http_client
    admin = staff_headers(client, sessions, "admin2@example.test", "administrator")
    reviewer = staff_headers(client, sessions, "reviewer2@example.test", "reviewer")
    old = utcnow() - timedelta(hours=2)
    with sessions() as db:
        case = Case(complaint_id="OBH-REOPEN-CLOCK", title="Fictional case", description="Fictional text",
                    severity="High", created_at=old, review_clock_started_at=old)
        db.add(case)
        db.commit()
        case_id = case.id
    item = client.get("/api/v1/review/queue", headers=reviewer).json()["items"][0]
    assert item["review_due_at"] is None and item["review_overdue"] is False
    url = "/api/v1/admin/review-response-targets/High"
    assert client.put(url, headers=admin, json={"minutes": 60, "reason": "Fictional response policy"}).status_code == 200
    assert client.post("/api/v1/admin/review-escalations/run", headers=admin).json()["newly_escalated"] == 1
    with sessions() as db:
        case = db.get(Case, case_id)
        case.status = "Closed"
        case.closed_at = utcnow()
        db.commit()
        from app.services.workflow import reopen
        reopen(db, case, "Fictional reopening reason")
    item = client.get("/api/v1/review/queue", headers=reviewer).json()["items"][0]
    assert item["review_overdue"] is False
    assert item["review_escalated_at"] is None
    assert client.post("/api/v1/admin/review-escalations/run", headers=admin).json()["newly_escalated"] == 0


def test_queue_filters_apply_to_the_whole_queue_with_filtered_totals(http_client):
    client, sessions = http_client
    admin = staff_headers(client, sessions, "admin3@example.test", "administrator")
    reviewer = staff_headers(client, sessions, "reviewer3@example.test", "reviewer")
    old = utcnow() - timedelta(hours=3)
    fresh = utcnow()
    rows = [
        ("OBH-Q-001", "Fictional alpha", "Critical", "Submitted", old),
        ("OBH-Q-002", "Fictional beta", "Critical", "Reviewed", old),
        ("OBH-Q-003", "Fictional 100% gamma", "Low", "Submitted", fresh),
        ("OBH-Q-004", "Fictional delta", "Low", "Submitted", old),
    ]
    with sessions() as db:
        for cid, title, severity, status, started in rows:
            db.add(Case(
                complaint_id=cid, title=title, description="Fictional text", severity=severity,
                status=status, created_at=started, review_clock_started_at=started,
            ))
        db.commit()
    for severity in ("Critical", "Low"):
        response = client.put(f"/api/v1/admin/review-response-targets/{severity}", headers=admin,
                              json={"minutes": 60, "reason": "Fictional response policy"})
        assert response.status_code == 200

    def ids(**params):
        body = client.get("/api/v1/review/queue", headers=reviewer, params=params).json()
        return {item["complaint_id"] for item in body["items"]}, body["total"]

    assert ids()[1] == 4
    assert ids(severity="Critical") == ({"OBH-Q-001", "OBH-Q-002"}, 2)
    assert ids(status="Reviewed") == ({"OBH-Q-002"}, 1)
    assert ids(q="delta") == ({"OBH-Q-004"}, 1)
    assert ids(q="q-003") == ({"OBH-Q-003"}, 1)
    assert ids(q="100%") == ({"OBH-Q-003"}, 1)
    assert ids(q="%")[1] == 1  # wildcard characters are literal, not patterns
    assert ids(overdue="true") == ({"OBH-Q-001", "OBH-Q-004"}, 2)
    assert ids(overdue="false") == ({"OBH-Q-002", "OBH-Q-003"}, 2)
    assert ids(severity="Low", overdue="true") == ({"OBH-Q-004"}, 1)
    page = client.get("/api/v1/review/queue", headers=reviewer, params={"limit": 1, "offset": 1, "overdue": "true"}).json()
    assert page["total"] == 2 and len(page["items"]) == 1
    for bad in ({"severity": "Urgent"}, {"status": "Closed"}, {"overdue": "maybe"}, {"q": "x" * 81}):
        assert client.get("/api/v1/review/queue", headers=reviewer, params=bad).status_code == 422
    assert client.get("/api/v1/review/queue", params={"severity": "Low"}).status_code == 401
