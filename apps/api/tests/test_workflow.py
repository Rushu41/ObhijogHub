from io import BytesIO

import pytest
from pypdf import PdfReader
from sqlalchemy import select

from app.core.config import settings
from app.models import AbuseCategory, CaseMessage, CaseNote, IdentityDisclosure, StaffUnit
from app.services.analysis import analyze_case
from app.services.audit import verify_chain
from app.services.cases import create_anonymous
from app.services.consent import disclose, grant, revoke
from app.services.drafts import approve_draft, generate_draft
from app.services.identity import begin_otp, upgrade, verify_otp
from app.services.report_pack import build_report_pack
from app.services.staff import create_staff
from app.services.workflow import add_note, raise_severity, reopen, review_case, send_message


def test_review_draft_and_internal_note_boundary(db):
    case, _ = create_anonymous(
        db, "Online threat", "Threatening messages were sent to me.", True, ["threat_to_life"]
    )
    assert case.severity == "Critical"
    reviewer, _ = create_staff(db, "reviewer@example.test", "long secure password", "reviewer")
    db.add(AbuseCategory(slug="threats", name_en="Threats", name_bn="হুমকি"))
    db.commit()
    decision = review_case(db, case, reviewer, "High", "threats", "Reviewed the submitted context")
    assert decision.category_id is not None
    assert case.status == "Reviewed" and case.severity == "High"
    note = add_note(db, case, reviewer, "Internal assessment")
    message = send_message(db, case, "reviewer", reviewer.id, "Please provide more context")
    assert db.scalar(select(CaseNote).where(CaseNote.id == note.id)) is not None
    assert db.scalar(select(CaseMessage).where(CaseMessage.id == message.id)) is not None
    draft = generate_draft(db, case, reviewer)
    assert case.status == "Draft ready"
    assert "Possible offences" in draft.text_en
    assert "None selected" in draft.text_en
    approved = approve_draft(db, case, draft.text_bn, draft.text_en)
    assert approved.approved_at is not None
    pdf = build_report_pack(db, case)
    assert pdf.startswith(b"%PDF")
    text = "\n".join(page.extract_text() for page in PdfReader(BytesIO(pdf)).pages)
    assert case.complaint_id in text and "Possible offences" in text
    assert verify_chain(db)


def test_identity_release_requires_case_specific_consent(db):
    case, _ = create_anonymous(
        db, "Online threat", "A threat was sent to me via a private message.", True
    )
    unit = StaffUnit(name="Fictional demo unit", pilot_enabled=True)
    db.add(unit)
    db.commit()
    officer, _ = create_staff(
        db, "officer@example.test", "long secure password", "officer", unit_id=unit.id
    )
    challenge, code = begin_otp(db, case, "01712345678")
    assert verify_otp(db, case, challenge.id, code)
    upgrade(db, case, challenge.id, 2, None, None)
    case.routed_unit_id = unit.id
    case.assigned_staff_id = officer.id
    db.commit()
    with pytest.raises(ValueError, match="consent"):
        disclose(db, case, officer)
    consent = grant(db, case, officer.id, "Contact for this case", "phone")
    assert disclose(db, case, officer) == {"phone": "+8801712345678"}
    record = db.scalar(select(IdentityDisclosure))
    assert record.consent_id == consent.id and record.fields == "phone"
    revoke(db, case, consent.id)
    with pytest.raises(ValueError, match="consent"):
        disclose(db, case, officer)
    assert verify_chain(db)


def test_predictions_stay_pending_until_human_review(db, monkeypatch):
    case, _ = create_anonymous(db, "Online threat", "A threatening message was sent online.", True)
    reviewer, _ = create_staff(db, "reviewer@example.test", "long secure password", "reviewer")
    db.add(AbuseCategory(slug="threats", name_en="Threats", name_bn="হুমকি"))
    db.commit()
    monkeypatch.setenv("ML_SERVICE_URL", "http://127.0.0.1:8001")
    settings.cache_clear()

    class FakeResponse:
        def raise_for_status(self):
            pass

        def json(self):
            return {
                "suggestions": [
                    {
                        "label": "threats",
                        "confidence": 0.55,
                        "provider": "rule-based-development",
                        "model_version": "0.1.0",
                        "analyzed_at": "2026-11-05T00:00:00Z",
                        "evidence_reference": f"case:{case.id}",
                    }
                ]
            }

    monkeypatch.setattr("app.services.analysis.httpx.post", lambda *args, **kwargs: FakeResponse())
    prediction = analyze_case(db, case, reviewer)[0]
    assert prediction.review_state == "pending"
    review_case(db, case, reviewer, "Medium", "threats", "Reviewed the visible context")
    assert prediction.review_state == "confirmed"


def test_victim_can_raise_severity_and_reopen_within_thirty_days(db):
    from app.core.security import utcnow

    case, _ = create_anonymous(
        db, "Repeated abuse", "The messages have become more urgent today.", True
    )
    assert case.severity == "Low"
    with pytest.raises(ValueError, match="only be raised"):
        raise_severity(db, case, "Low", "I feel unsafe")
    raise_severity(db, case, "High", "The threats have become direct")
    assert case.severity == "High"
    case.status = "Closed"
    case.closed_at = utcnow()
    db.commit()
    reopen(db, case, "The harassment resumed today")
    assert case.status == "Submitted" and case.closed_at is None
    assert verify_chain(db)
