from datetime import date

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.security import decrypt_identity, utcnow
from app.models import CitizenProfile, CitizenSession
from app.services.cases import create_anonymous
from app.services.citizens import complete_onboarding, login, register, session_user
from app.services.enforcement import record_false_report
from app.services.nid_ocr import (
    IdentityExtraction,
    _identity_from_text,
    read_verified_document,
    store_pending,
)
from app.services.staff import create_staff
from app.services.witnesses import by_token, invite, reveal_contact, submit


def test_citizen_onboarding_encrypts_unique_identity(db, monkeypatch, tmp_path):
    monkeypatch.setenv("IDENTITY_DOCUMENT_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    citizen, raw = register(db, "victim@example.test", "a separate safe password")
    assert session_user(db, raw).id == citizen.id
    assert login(db, citizen.email, "wrong password") is None
    monkeypatch.setattr(
        "app.services.nid_ocr.extract_identity",
        lambda content, media: IdentityExtraction("1234567890", "Test Citizen", "2000-01-02"),
    )
    document, extraction = store_pending(
        db, citizen, "nid.png", "image/png", b"\x89PNG\r\n\x1a\nmock"
    )
    candidate = extraction.nid
    assert candidate == "1234567890"
    profile = complete_onboarding(
        db,
        citizen,
        document.id,
        candidate,
        "Test Citizen",
        "01712345678",
        date(2000, 1, 2),
        "Dhaka",
    )
    assert profile.nid_number_encrypted != candidate.encode()
    assert citizen.onboarding_completed_at is not None
    assert decrypt_identity(profile.full_name_encrypted) == "Test Citizen"
    other, _ = register(db, "other@example.test", "another safe password")
    monkeypatch.setattr(
        "app.services.nid_ocr.extract_identity",
        lambda content, media: IdentityExtraction(candidate, None, None),
    )
    other_document, _ = store_pending(
        db, other, "other.png", "image/png", b"\x89PNG\r\n\x1a\nother"
    )
    with pytest.raises(ValueError, match="already linked"):
        complete_onboarding(
            db,
            other,
            other_document.id,
            candidate,
            "Other Citizen",
            "01812345678",
            date(1999, 2, 3),
            "Chattogram",
        )


def test_database_identity_document_storage(db, monkeypatch, tmp_path):
    monkeypatch.setenv("IDENTITY_DOCUMENT_STORAGE_MODE", "database")
    monkeypatch.setenv("IDENTITY_DOCUMENT_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    citizen, _ = register(db, "database-storage@example.test", "a separate safe password")
    content = b"\x89PNG\r\n\x1a\nencrypted database document"
    monkeypatch.setattr(
        "app.services.nid_ocr.extract_identity",
        lambda value, media: IdentityExtraction("1234567890", None, None),
    )
    document, _ = store_pending(db, citizen, "nid.png", "image/png", content)
    assert document.content_encrypted and document.content_encrypted != content
    assert read_verified_document(document) == content
    assert not any(tmp_path.iterdir())


def test_ocr_extracts_name_and_birth_date_suggestions():
    english = _identity_from_text(
        "National ID 1234 567 890\nName: Test Citizen\nDate of Birth: 02 Jan 2000"
    )
    assert english == IdentityExtraction("1234567890", "Test Citizen", "2000-01-02")

    bangla = _identity_from_text(
        "জাতীয় পরিচয় নম্বর ১২৩৪৫৬৭৮৯০\nনাম: পরীক্ষামূলক নাগরিক\nজন্ম তারিখ: ০৩/০২/১৯৯৯"
    )
    assert bangla == IdentityExtraction("1234567890", "পরীক্ষামূলক নাগরিক", "1999-02-03")


def test_five_confirmed_false_reports_suspend_and_revoke_sessions(db):
    citizen, raw = register(db, "reports@example.test", "a separate safe password")
    citizen.onboarding_completed_at = utcnow()
    reviewer, _ = create_staff(
        db, "reviewer-false@example.test", "long secure password", "reviewer"
    )
    db.commit()
    for index in range(5):
        case, _ = create_anonymous(
            db,
            f"Report {index}",
            "This report has enough content for a reviewer decision.",
            True,
            citizen_id=citizen.id,
        )
        _, count, suspended = record_false_report(
            db, case, reviewer, f"Documented review evidence for false report number {index}"
        )
        assert count == index + 1
        assert suspended is (index == 4)
    assert not citizen.active and citizen.legal_review_flag
    assert session_user(db, raw) is None
    assert db.scalar(
        select(CitizenSession).where(CitizenSession.citizen_id == citizen.id)
    ).revoked_at


def test_witness_controls_contact_consent(db):
    citizen, _ = register(db, "owner@example.test", "a separate safe password")
    citizen.onboarding_completed_at = utcnow()
    db.commit()
    case, _ = create_anonymous(
        db,
        "Witnessed abuse",
        "A witness saw the abusive messages when they were posted.",
        True,
        citizen_id=citizen.id,
    )
    invitation, raw = invite(db, case, citizen, "Classmate", "Saw the public post")
    assert by_token(db, raw).id == invitation.id
    submit(
        db,
        invitation,
        "I personally saw the public post and preserved its date and context.",
        "01700000000",
        False,
        True,
    )
    with pytest.raises(ValueError, match="did not consent"):
        reveal_contact(db, invitation, "officer-id")
    invitation.contact_consent = True
    db.commit()
    assert reveal_contact(db, invitation, "officer-id") == "01700000000"
    assert db.scalar(select(CitizenProfile)) is None
