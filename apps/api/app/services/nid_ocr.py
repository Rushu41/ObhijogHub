"""Private NID document storage and local OCR. No identity data leaves the device."""

import hashlib
import os
import re
import secrets
import shutil
from dataclasses import dataclass
from datetime import datetime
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


@dataclass(frozen=True)
class IdentityExtraction:
    nid: str | None
    full_name: str | None
    date_of_birth: str | None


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


def _identity_from_text(text: str) -> IdentityExtraction:
    translated = text.translate(str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789"))
    full_name = None
    name_match = re.search(
        r"(?im)^\s*(?:name|নাম)\s*[:：-]\s*([^\r\n]{2,200})$",
        translated,
    )
    if name_match:
        candidate = re.sub(r"\s+", " ", name_match.group(1)).strip(" .,-")
        if candidate and not re.search(
            r"(?i)\b(?:father|mother|husband|wife|date of birth|dob|nid|id no)\b|(?:পিতা|মাতা|জন্ম)",
            candidate,
        ):
            full_name = candidate[:200]

    date_of_birth = None
    date_match = re.search(
        r"(?i)(?:date\s+of\s+birth|d\.?o\.?b\.?|জন্ম\s*তারিখ)\s*[:：-]?\s*"
        r"(\d{1,2}[./-]\d{1,2}[./-]\d{4}|\d{4}[./-]\d{1,2}[./-]\d{1,2}|"
        r"\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})",
        translated,
    )
    if date_match:
        raw = re.sub(r"\s+", " ", date_match.group(1)).strip()
        for date_format in (
            "%d/%m/%Y", "%d-%m-%Y", "%d.%m.%Y",
            "%Y/%m/%d", "%Y-%m-%d", "%Y.%m.%d",
            "%d %b %Y", "%d %B %Y",
        ):
            try:
                # This is a date-only civil value; timezone conversion is intentionally inapplicable.
                date_of_birth = datetime.strptime(  # noqa: DTZ007
                    raw.title(), date_format
                ).date().isoformat()
                break
            except ValueError:
                continue

    candidates = _nid_candidates(translated)
    return IdentityExtraction(
        nid=candidates[0] if candidates else None,
        full_name=full_name,
        date_of_birth=date_of_birth,
    )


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


def extract_identity(content: bytes, media_type: str) -> IdentityExtraction:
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
    return _identity_from_text(text)


def extract_nid(content: bytes, media_type: str) -> str | None:
    """Compatibility helper for callers that only need the NID candidate."""
    return extract_identity(content, media_type).nid


def store_pending(
    db: Session,
    citizen: CitizenUser,
    filename: str,
    media_type: str,
    content: bytes,
) -> tuple[CitizenIdentityDocument, IdentityExtraction]:
    if citizen.onboarding_completed_at:
        raise ValueError("Onboarding is already complete")
    extraction = extract_identity(content, media_type)
    candidate = extraction.nid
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
        return row, extraction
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
