"""Approved evidence sealing and live integrity verification for the local prototype."""

import hashlib
import os
import secrets
from io import BytesIO
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from PIL import Image, UnidentifiedImageError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import _key, utcnow
from app.models import Case, Evidence
from app.services.audit import append_audit

SIGNATURES = {
    "image/png": (b"\x89PNG\r\n\x1a\n", 25 * 1024 * 1024),
    "image/jpeg": (b"\xff\xd8\xff", 25 * 1024 * 1024),
    "application/pdf": (b"%PDF-", 25 * 1024 * 1024),
    "video/mp4": (b"\x00\x00", 100 * 1024 * 1024),
}


def _storage_path(key: str) -> Path:
    if not key.isascii() or not key.isalnum():
        raise ValueError("Invalid storage key")
    root = Path(settings().evidence_storage_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root / key


def _valid_content(media_type: str, content: bytes) -> bool:
    if media_type not in SIGNATURES:
        return False
    signature, limit = SIGNATURES[media_type]
    if not content or len(content) > limit or not content.startswith(signature):
        return False
    return media_type != "video/mp4" or content[4:8] == b"ftyp"


def _sanitised_image(media_type: str, content: bytes) -> bytes | None:
    if media_type not in ("image/png", "image/jpeg"):
        return None
    try:
        with Image.open(BytesIO(content)) as image:
            if image.width * image.height > 25_000_000:
                raise ValueError("Image dimensions exceed the limit")
            if image.format != ("PNG" if media_type == "image/png" else "JPEG"):
                raise ValueError("Image content does not match media type")
            image.verify()
        with Image.open(BytesIO(content)) as image:
            output = BytesIO()
            image.convert("RGB").save(
                output, format="PNG"
            )  # Re-encode without EXIF/location metadata.
            return output.getvalue()
    except (UnidentifiedImageError, OSError) as exc:
        raise ValueError("Invalid image content") from exc


def _write_encrypted(path: Path, content: bytes) -> None:
    nonce = secrets.token_bytes(12)
    encrypted = nonce + AESGCM(_key("evidence_key_base64")).encrypt(nonce, content, None)
    with path.open("xb") as file:
        file.write(encrypted)
        file.flush()
        os.fsync(file.fileno())
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def seal(
    db: Session,
    case: Case,
    filename: str,
    media_type: str,
    content: bytes,
    approved: bool,
    source_url: str | None = None,
) -> Evidence:
    if settings().app_env != "development":
        raise ValueError(
            "Evidence upload is disabled until a malware scanner and private storage are configured"
        )
    if not approved:
        raise ValueError("Explicit victim approval is required before upload")
    if not _valid_content(media_type, content):
        raise ValueError("Unsupported or invalid file content")
    if source_url and (
        len(source_url) > 2000 or not source_url.startswith(("https://", "http://"))
    ):
        raise ValueError("Source URL must be an HTTP(S) URL of at most 2000 characters")
    name = Path(filename.replace("\\", "/")).name[:200] or "evidence"
    derivative = _sanitised_image(media_type, content)
    digest = hashlib.sha256(content).hexdigest()
    key = secrets.token_hex(24)
    path = _storage_path(key)
    derivative_key = secrets.token_hex(24) if derivative else None
    derivative_path = _storage_path(derivative_key) if derivative_key else None
    try:
        _write_encrypted(path, content)
        if derivative_path and derivative:
            _write_encrypted(derivative_path, derivative)
        row = Evidence(
            case_id=case.id,
            original_filename=name,
            media_type=media_type,
            size=len(content),
            sha256=digest,
            storage_key=key,
            derivative_storage_key=derivative_key,
            derivative_sha256=hashlib.sha256(derivative).hexdigest() if derivative else None,
            uploader_role="victim",
            source_url=source_url,
            local_sealed_at=utcnow(),
        )
        db.add(row)
        db.flush()
        append_audit(db, "evidence.sealed", row.id)
        db.commit()
        return row
    except Exception:
        db.rollback()
        path.unlink(missing_ok=True)
        if derivative_path:
            derivative_path.unlink(missing_ok=True)
        raise


def read_verified(db: Session, row: Evidence) -> bytes:
    try:
        encrypted = _storage_path(row.storage_key).read_bytes()
        content = AESGCM(_key("evidence_key_base64")).decrypt(encrypted[:12], encrypted[12:], None)
    except (OSError, ValueError, InvalidTag, RuntimeError):
        row.integrity_failed = True
        append_audit(db, "evidence.integrity_failed", row.id)
        db.commit()
        raise ValueError("Evidence cannot be verified")
    if hashlib.sha256(content).hexdigest() != row.sha256:
        row.integrity_failed = True
        append_audit(db, "evidence.integrity_failed", row.id)
        db.commit()
        raise ValueError("Evidence hash mismatch")
    append_audit(db, "evidence.viewed_verified", row.id)
    db.commit()
    return content


def read_staff_derivative(db: Session, row: Evidence, staff_id: str) -> bytes:
    if not row.derivative_storage_key or not row.derivative_sha256:
        raise ValueError("No sanitised image copy is available")
    read_verified(db, row)
    try:
        encrypted = _storage_path(row.derivative_storage_key).read_bytes()
        derivative = AESGCM(_key("evidence_key_base64")).decrypt(
            encrypted[:12], encrypted[12:], None
        )
    except (OSError, ValueError, InvalidTag, RuntimeError) as exc:
        row.integrity_failed = True
        append_audit(db, "evidence.derivative_failed", row.id, staff_id)
        db.commit()
        raise ValueError("Sanitised copy cannot be verified") from exc
    if hashlib.sha256(derivative).hexdigest() != row.derivative_sha256:
        row.integrity_failed = True
        append_audit(db, "evidence.derivative_failed", row.id, staff_id)
        db.commit()
        raise ValueError("Sanitised copy hash mismatch")
    append_audit(db, "evidence.staff_reveal", row.id, staff_id)
    db.commit()
    return derivative
