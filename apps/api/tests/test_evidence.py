import hashlib
from io import BytesIO

import pytest
from PIL import Image
from sqlalchemy import select

from app.core.config import settings
from app.models import Evidence
from app.services.audit import verify_chain
from app.services.cases import create_anonymous
from app.services.evidence import read_staff_derivative, read_verified, seal


def test_approved_seal_and_live_hash_check(db, monkeypatch, tmp_path):
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    case, _ = create_anonymous(
        db, "Online threat", "A repeated online threat was sent to me.", True
    )
    buffer = BytesIO()
    Image.new("RGB", (2, 2), "teal").save(buffer, format="PNG")
    content = buffer.getvalue()
    with pytest.raises(ValueError, match="approval"):
        seal(db, case, "image.png", "image/png", content, False)
    assert db.scalar(select(Evidence)) is None
    row = seal(db, case, "image.png", "image/png", content, True)
    assert row.sha256 == hashlib.sha256(content).hexdigest()
    assert row.trusted_timestamp_reference is None
    path = tmp_path / row.storage_key
    assert content not in path.read_bytes()
    assert read_verified(db, row) == content
    derivative = read_staff_derivative(db, row, "staff-demo-id")
    with Image.open(BytesIO(derivative)) as shared:
        assert shared.format == "PNG"
        assert not shared.getexif()
    assert verify_chain(db)
    path.write_bytes(b"tampered")
    with pytest.raises(ValueError, match="cannot be verified"):
        read_verified(db, row)
    assert row.integrity_failed
    assert verify_chain(db)


def _png() -> bytes:
    buffer = BytesIO()
    Image.new("RGB", (2, 2), "teal").save(buffer, format="PNG")
    return buffer.getvalue()


def _case(db):
    case, _ = create_anonymous(db, "Online threat", "A repeated online threat was sent.", True)
    return case


def test_media_type_is_normalised_and_mismatched_content_rejected(db, monkeypatch, tmp_path):
    from app.services.evidence import normalise_media_type

    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    assert normalise_media_type("Image/JPG; q=1") == "image/jpeg"
    case = _case(db)
    row = seal(db, case, "shot.png", "IMAGE/PNG", _png(), True)
    assert row.media_type == "image/png"
    with pytest.raises(ValueError, match="invalid file content"):
        seal(db, case, "fake.png", "image/png", b"not really a png", True)
    with pytest.raises(ValueError, match="invalid file content"):
        seal(db, case, "script.exe", "application/x-msdownload", b"MZ\x90\x00", True)


def test_oversized_evidence_is_rejected_before_storage(db, monkeypatch, tmp_path):
    from app.services import evidence as evidence_service

    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    limits = dict(evidence_service.SIGNATURES)
    limits["image/png"] = (limits["image/png"][0], 10)
    monkeypatch.setattr(evidence_service, "SIGNATURES", limits)
    with pytest.raises(evidence_service.EvidenceTooLarge):
        seal(db, _case(db), "big.png", "image/png", _png(), True)
    assert list(tmp_path.iterdir()) == []


def test_malware_verdict_blocks_sealing(db, monkeypatch, tmp_path):
    from app.services import evidence as evidence_service
    from app.services.evidence_adapters import ScanResult

    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    monkeypatch.setattr(
        evidence_service,
        "scan_for_malware",
        lambda content, media_type: ScanResult("infected", "test-scanner", "test signature"),
    )
    with pytest.raises(ValueError, match="malware"):
        seal(db, _case(db), "image.png", "image/png", _png(), True)
    assert db.scalar(select(Evidence)) is None


def test_tampered_derivative_fails_and_duplicate_is_found(db, monkeypatch, tmp_path):
    from app.services.evidence import find_duplicate

    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    case = _case(db)
    content = _png()
    row = seal(db, case, "image.png", "image/png", content, True)
    assert find_duplicate(db, case, content).id == row.id
    assert find_duplicate(db, case, content + b"x") is None
    (tmp_path / row.derivative_storage_key).write_bytes(b"tampered")
    with pytest.raises(ValueError, match="Sanitised copy"):
        read_staff_derivative(db, row, "staff-demo-id")
    assert row.integrity_failed
    assert verify_chain(db)
