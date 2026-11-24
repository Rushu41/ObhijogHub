"""False-report appeals, overturn and reinstatement, plus citizen-side witness privacy."""

import pytest
from sqlalchemy import select

from app.core.security import totp_code, utcnow
from app.models import AuditLog, CitizenUser, FalseReportFinding
from app.services.audit import verify_chain
from app.services.cases import create_anonymous
from app.services.citizens import login, register
from app.services.enforcement import (
    SUSPENSION_REASON,
    appeal_status,
    decide_appeal,
    record_false_report,
    submit_appeal,
)
from app.services.staff import create_staff
from app.services.witnesses import by_token, cancel_invite, invite, submit

APPEAL_TEXT = (
    "I reported a real threat. The screenshots were taken from my own phone and the "
    "account that sent them is still online."
)
DECISION_TEXT = "The original evidence was re-checked and is consistent with the report."


def _suspended_citizen(db):
    citizen, _ = register(db, "appeal@example.test", "a separate safe password")
    citizen.onboarding_completed_at = utcnow()
    finder, _ = create_staff(db, "finder@example.test", "long secure password", "reviewer")
    db.commit()
    cases = []
    for index in range(5):
        case, passphrase = create_anonymous(
            db,
            f"Report {index}",
            "This report has enough content for a reviewer decision.",
            True,
            citizen_id=citizen.id,
        )
        record_false_report(
            db, case, finder, f"Documented review evidence for false report number {index}"
        )
        cases.append((case, passphrase))
    assert not citizen.active and citizen.ban_reason == SUSPENSION_REASON
    return citizen, finder, cases


def test_overturned_appeal_reinstates_and_keeps_the_record(db):
    citizen, finder, cases = _suspended_citizen(db)
    case = cases[0][0]
    assert appeal_status(db, case)["appeal"] is None
    with pytest.raises(ValueError, match="between 50 and 3000"):
        submit_appeal(db, case, "too short")
    appeal = submit_appeal(db, case, APPEAL_TEXT)
    assert appeal.statement_encrypted != APPEAL_TEXT.encode()
    with pytest.raises(ValueError, match="already been submitted"):
        submit_appeal(db, case, APPEAL_TEXT)
    with pytest.raises(PermissionError, match="different staff member"):
        decide_appeal(db, appeal, finder, "overturned", DECISION_TEXT)
    second, _ = create_staff(db, "second@example.test", "long secure password", "reviewer")
    decided, count, reinstated = decide_appeal(db, appeal, second, "overturned", DECISION_TEXT)
    assert decided.status == "overturned" and count == 4 and reinstated
    assert citizen.active and citizen.banned_at is None and not citizen.legal_review_flag
    finding = db.scalar(select(FalseReportFinding).where(FalseReportFinding.case_id == case.id))
    assert finding.status == "overturned" and finding.overturned_by_staff_id == second.id
    assert db.scalar(select(FalseReportFinding).where(FalseReportFinding.id == finding.id))
    assert login(db, citizen.email, "a separate safe password") is not None
    with pytest.raises(ValueError, match="already been decided"):
        decide_appeal(db, appeal, second, "upheld", DECISION_TEXT)
    status = appeal_status(db, case)
    assert status["finding"]["status"] == "overturned"
    assert status["appeal"]["status"] == "overturned"
    actions = set(db.scalars(select(AuditLog.action)).all())
    assert {
        "false_report.appeal_submitted",
        "false_report.appeal_overturned",
        "case.false_report_overturned",
        "citizen.reinstated_after_appeal",
    } <= actions
    assert verify_chain(db)


def test_upheld_appeal_keeps_suspension(db):
    citizen, _, cases = _suspended_citizen(db)
    second, _ = create_staff(db, "second@example.test", "long secure password", "reviewer")
    appeal = submit_appeal(db, cases[1][0], APPEAL_TEXT)
    decided, count, reinstated = decide_appeal(db, appeal, second, "upheld", DECISION_TEXT)
    assert decided.status == "upheld" and count == 5 and not reinstated
    assert not citizen.active
    with pytest.raises(ValueError, match="no active"):
        submit_appeal(
            db, create_anonymous(db, "Other", "A report without findings.", True)[0], APPEAL_TEXT
        )
    assert verify_chain(db)


def test_overturning_one_of_six_does_not_reinstate(db):
    citizen, finder, cases = _suspended_citizen(db)
    extra, _ = create_anonymous(
        db,
        "Report 5",
        "This report has enough content for a reviewer decision.",
        True,
        citizen_id=citizen.id,
    )
    record_false_report(db, extra, finder, "Documented review evidence for the sixth report")
    second, _ = create_staff(db, "second@example.test", "long secure password", "reviewer")
    appeal = submit_appeal(db, cases[2][0], APPEAL_TEXT)
    _, count, reinstated = decide_appeal(db, appeal, second, "overturned", DECISION_TEXT)
    assert count == 5 and not reinstated and not citizen.active


def _staff_headers(client, sessions, email, role):
    with sessions() as db:
        _, secret = create_staff(db, email, "correct horse battery staple", role)
    login_response = client.post(
        "/api/v1/staff/login",
        json={
            "email": email,
            "password": "correct horse battery staple",
            "totp_code": totp_code(secret),
        },
    )
    assert login_response.status_code == 200, login_response.text
    return {"Authorization": f"Bearer {login_response.json()['token']}"}


def test_appeal_http_flow_and_role_boundaries(http_client):
    client, sessions = http_client
    with sessions() as db:
        _, _, cases = _suspended_citizen(db)
        complaint_id, passphrase = cases[0][0].complaint_id, cases[0][1]
    creds = {"complaint_id": complaint_id, "passphrase": passphrase}
    status = client.post("/api/v1/cases/false-report/status", json=creds)
    assert status.status_code == 200 and status.json()["finding"]["status"] == "active"
    wrong = {**creds, "passphrase": "wrong words wrong words"}
    appeal_body = {**wrong, "statement": APPEAL_TEXT}
    assert client.post("/api/v1/cases/false-report/appeal", json=appeal_body).status_code == 401
    created = client.post(
        "/api/v1/cases/false-report/appeal", json={**creds, "statement": APPEAL_TEXT}
    )
    assert created.status_code == 201 and created.json()["status"] == "pending"
    appeal_id = created.json()["appeal_id"]
    again = client.post(
        "/api/v1/cases/false-report/appeal", json={**creds, "statement": APPEAL_TEXT}
    )
    assert again.status_code == 400

    officer = _staff_headers(client, sessions, "officer@example.test", "officer")
    reviewer = _staff_headers(client, sessions, "reviewer2@example.test", "reviewer")
    assert client.get("/api/v1/review/appeals", headers=officer).status_code == 403
    assert client.get("/api/v1/review/appeals").status_code == 401
    listed = client.get("/api/v1/review/appeals", headers=reviewer).json()["items"]
    assert [item["id"] for item in listed] == [appeal_id]
    assert "statement" not in listed[0]
    detail = client.get(f"/api/v1/review/appeals/{appeal_id}", headers=reviewer).json()
    assert detail["statement"] == APPEAL_TEXT
    assert client.get("/api/v1/review/appeals/missing", headers=reviewer).status_code == 404
    bad = client.post(
        f"/api/v1/review/appeals/{appeal_id}/decision",
        headers=reviewer,
        json={"outcome": "guilty", "reason": DECISION_TEXT},
    )
    assert bad.status_code == 422
    decided = client.post(
        f"/api/v1/review/appeals/{appeal_id}/decision",
        headers=reviewer,
        json={"outcome": "overturned", "reason": DECISION_TEXT},
    )
    assert decided.status_code == 200, decided.text
    assert decided.json() == {
        "status": "overturned",
        "findings_in_30_days": 4,
        "account_reinstated": True,
    }
    repeat = client.post(
        f"/api/v1/review/appeals/{appeal_id}/decision",
        headers=reviewer,
        json={"outcome": "upheld", "reason": DECISION_TEXT},
    )
    assert repeat.status_code == 400
    final = client.post("/api/v1/cases/false-report/status", json=creds).json()
    assert final["appeal"]["status"] == "overturned"
    with sessions() as db:
        assert db.scalar(select(CitizenUser.active)) is True


def test_finder_cannot_decide_their_own_appeal_over_http(http_client):
    client, sessions = http_client
    with sessions() as db:
        citizen, _ = register(db, "own@example.test", "a separate safe password")
        _, secret = create_staff(
            db, "self@example.test", "correct horse battery staple", "reviewer"
        )
        case, passphrase = create_anonymous(
            db,
            "Report",
            "This report has enough content for a reviewer decision.",
            True,
            citizen_id=citizen.id,
        )
    headers = {
        "Authorization": "Bearer "
        + client.post(
            "/api/v1/staff/login",
            json={
                "email": "self@example.test",
                "password": "correct horse battery staple",
                "totp_code": totp_code(secret),
            },
        ).json()["token"]
    }
    with sessions() as db:
        case_id = case.id
    recorded = client.post(
        f"/api/v1/review/cases/{case_id}/false-report",
        headers=headers,
        json={"reason": "Documented review evidence for this false report", "confirmed": True},
    )
    assert recorded.status_code == 200, recorded.text
    appeal = client.post(
        "/api/v1/cases/false-report/appeal",
        json={
            "complaint_id": case.complaint_id,
            "passphrase": passphrase,
            "statement": APPEAL_TEXT,
        },
    ).json()
    response = client.post(
        f"/api/v1/review/appeals/{appeal['appeal_id']}/decision",
        headers=headers,
        json={"outcome": "overturned", "reason": DECISION_TEXT},
    )
    assert response.status_code == 403


def test_citizen_sees_witness_status_only_and_can_cancel(http_client):
    client, sessions = http_client
    registered = client.post(
        "/api/v1/citizens/register",
        json={"email": "owner@example.test", "password": "a separate safe password"},
    )
    assert registered.status_code == 201, registered.text
    citizen_headers = {"Authorization": f"Bearer {registered.json()['token']}"}
    with sessions() as db:
        citizen = db.scalar(select(CitizenUser))
        case, _ = create_anonymous(
            db,
            "Witnessed abuse",
            "A witness saw the abusive messages online.",
            True,
            citizen_id=citizen.id,
        )
        used, _ = invite(db, case, citizen, "Classmate", "Saw the post")
        submit(db, used, "I personally saw the public post on that day.", "01700000000", True, True)
        unused, unused_raw = invite(db, case, citizen, "Neighbour", "Heard about it")
        complaint_id, used_id, unused_id = case.complaint_id, used.id, unused.id
    listed = client.get(f"/api/v1/citizens/cases/{complaint_id}/witnesses", headers=citizen_headers)
    assert listed.status_code == 200
    body = str(listed.json())
    assert "I personally saw" not in body and "01700000000" not in body
    assert {item["status"] for item in listed.json()["items"]} == {"submitted", "invited"}
    base = f"/api/v1/citizens/cases/{complaint_id}/witnesses"
    assert client.post(f"{base}/{used_id}/cancel", headers=citizen_headers).status_code == 400
    cancelled = client.post(f"{base}/{unused_id}/cancel", headers=citizen_headers)
    assert cancelled.status_code == 200 and cancelled.json()["status"] == "cancelled"
    assert client.post(f"{base}/{unused_id}/cancel", headers=citizen_headers).status_code == 400
    assert client.post(f"{base}/missing/cancel", headers=citizen_headers).status_code == 404
    assert client.post(f"{base}/{unused_id}/cancel").status_code == 401
    invitation = client.post("/api/v1/witness/invitation", json={"token": unused_raw})
    assert invitation.status_code == 404
    with sessions() as db:
        assert by_token(db, unused_raw) is None


def test_cancel_invite_is_owner_only(db):
    owner, _ = register(db, "owner2@example.test", "a separate safe password")
    other, _ = register(db, "other2@example.test", "a separate safe password")
    case, _ = create_anonymous(
        db, "Report", "A witness saw the abusive messages online.", True, citizen_id=owner.id
    )
    row, _ = invite(db, case, owner, "Friend", "Friend")
    with pytest.raises(PermissionError):
        cancel_invite(db, row, other)
    assert cancel_invite(db, row, owner).status == "cancelled"
    assert verify_chain(db)
