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
