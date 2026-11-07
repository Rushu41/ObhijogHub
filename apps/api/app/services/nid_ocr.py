"""Private NID document storage and local OCR. No identity data leaves the device."""

import hashlib
import os
import re
import secrets
import shutil
from io import BytesIO
from pathlib import Path

from PIL import Image, UnidentifiedImageError
from pypdf import PdfReader
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decrypt_identity_bytes, encrypt_identity, encrypt_identity_bytes
from app.models import CitizenIdentityDocument, CitizenUser
from app.services.audit import append_audit

MAX_NID_SIZE = 10 * 1024 * 1024
ALLOWED = {
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/jpeg": b"\xff\xd8\xff",
    "application/pdf": b"%PDF-",
}


def _path(key: str) -> Path:
    if not key.isascii() or not key.isalnum():
        raise ValueError("Invalid identity document key")
    root = Path(settings().identity_document_storage_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root / key


def _write_private(path: Path, content: bytes) -> None:
    encrypted = encrypt_identity_bytes(content)
    with path.open("xb") as file:
        file.write(encrypted)
        file.flush()
        os.fsync(file.fileno())
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _database_storage() -> bool:
    mode = settings().identity_document_storage_mode.strip().lower()
    if mode not in {"file", "database"}:
        raise RuntimeError("IDENTITY_DOCUMENT_STORAGE_MODE must be file or database")
    # Vercel's bundled application directory is read-only. Identity documents
    # must use the encrypted database column even if an old env value says file.
    if os.getenv("VERCEL") == "1":
        return True
    return mode == "database"


def _nid_candidates(text: str) -> list[str]:
    translated = text.translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))
    found: list[str] = []
    for raw in re.findall(r"(?<!\d)(?:\d[\s-]?){10,17}(?!\d)", translated):
        digits = re.sub(r"\D", "", raw)
        if len(digits) in (10, 13, 17) and digits not in found:
            found.append(digits)
    return found


def _tesseract_text(image: Image.Image) -> str:
    try:
        import pytesseract
    except ImportError as exc:
        raise RuntimeError("Local OCR is not installed") from exc
    configured = settings().tesseract_cmd.strip()
    command = configured or shutil.which("tesseract")
    if not command:
        common = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
        command = str(common) if common.exists() else ""
    if not command:
        raise RuntimeError("Install Tesseract OCR or configure TESSERACT_CMD")
    pytesseract.pytesseract.tesseract_cmd = command
    return pytesseract.image_to_string(image.convert("RGB"), config="--psm 6")


def extract_nid(content: bytes, media_type: str) -> str | None:
    if media_type not in ALLOWED or not content.startswith(ALLOWED[media_type]):
        raise ValueError("Upload a valid PNG, JPEG, or PDF")
    if not content or len(content) > MAX_NID_SIZE:
        raise ValueError("NID document must be no larger than 10 MB")
    text = ""
    if media_type == "application/pdf":
        try:
            reader = PdfReader(BytesIO(content))
            if not reader.pages or len(reader.pages) > 3:
                raise ValueError("NID PDF must contain between one and three pages")
            text = "\n".join(page.extract_text() or "" for page in reader.pages)
            if not _nid_candidates(text):
                try:
                    import fitz
                except ImportError as exc:
                    raise RuntimeError("Scanned PDF OCR requires PyMuPDF") from exc
                document = fitz.open(stream=content, filetype="pdf")
                text = "\n".join(
                    _tesseract_text(Image.open(BytesIO(page.get_pixmap(dpi=220).tobytes("png"))))
                    for page in document
                )
        except ValueError:
            raise
        except Exception as exc:
            raise ValueError("The PDF could not be read") from exc
    else:
        try:
            with Image.open(BytesIO(content)) as image:
                if image.width * image.height > 25_000_000:
                    raise ValueError("Image dimensions exceed the limit")
                text = _tesseract_text(image)
        except (UnidentifiedImageError, OSError) as exc:
            raise ValueError("The image could not be read") from exc
    candidates = _nid_candidates(text)
    return candidates[0] if candidates else None


def store_pending(
    db: Session,
    citizen: CitizenUser,
    filename: str,
    media_type: str,
    content: bytes,
) -> tuple[CitizenIdentityDocument, str | None]:
    if citizen.onboarding_completed_at:
        raise ValueError("Onboarding is already complete")
    candidate = extract_nid(content, media_type)
    existing = db.scalar(
        select(CitizenIdentityDocument).where(CitizenIdentityDocument.citizen_id == citizen.id)
    )
    if existing:
        if existing.status == "confirmed":
            raise ValueError("A confirmed identity document already exists")
        if not existing.content_encrypted:
            _path(existing.storage_key).unlink(missing_ok=True)
        db.delete(existing)
        db.flush()
    key = secrets.token_hex(24)
    database_storage = _database_storage()
    path = None if database_storage else _path(key)
    try:
        encrypted_content = encrypt_identity_bytes(content)
        if path is not None:
            _write_private(path, content)
        row = CitizenIdentityDocument(
            citizen_id=citizen.id,
            storage_key=key,
            original_filename=Path(filename.replace("\\", "/")).name[:200] or "nid-document",
            media_type=media_type,
            sha256=hashlib.sha256(content).hexdigest(),
            content_encrypted=encrypted_content if database_storage else None,
            extracted_nid_encrypted=encrypt_identity(candidate) if candidate else None,
        )
        db.add(row)
        db.flush()
        append_audit(db, "citizen.nid_ocr_completed", row.id, citizen.id)
        db.commit()
        return row, candidate
    except Exception:
        db.rollback()
        if path is not None:
            path.unlink(missing_ok=True)
        raise


def read_verified_document(row: CitizenIdentityDocument) -> bytes:
    encrypted = row.content_encrypted
    if encrypted is None:
        encrypted = _path(row.storage_key).read_bytes()
    content = decrypt_identity_bytes(encrypted)
    if hashlib.sha256(content).hexdigest() != row.sha256:
        raise ValueError("Identity document integrity check failed")
    return content
