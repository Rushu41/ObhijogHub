"""Cryptographic primitives. Secrets are supplied through environment variables."""

import base64
import hashlib
import hmac
import secrets
import struct
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError, VerifyMismatchError
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import settings

password_hasher = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=2)
WORDS = tuple(
    Path(__file__)
    .resolve()
    .parents[1]
    .joinpath("bip39_english.txt")
    .read_text(encoding="utf-8")
    .split()
)
assert len(WORDS) == 2048 and len(set(WORDS)) == 2048


def hash_secret(value: str) -> str:
    return password_hasher.hash(value)


def verify_secret(stored: str, value: str) -> bool:
    try:
        return password_hasher.verify(stored, value)
    except (VerifyMismatchError, VerificationError):
        return False


def generate_passphrase() -> str:
    # Six independent 11-bit indices provide 66 bits of entropy.
    return " ".join(WORDS[secrets.randbelow(len(WORDS))] for _ in range(6))


def _key(setting_name: str) -> bytes:
    raw = getattr(settings(), setting_name)
    try:
        key = base64.b64decode(raw, validate=True)
    except Exception as exc:
        raise RuntimeError(f"Configure {setting_name} with a unique base64 32-byte key") from exc
    if len(key) != 32:
        raise RuntimeError(f"Configure {setting_name} with a unique base64 32-byte key")
    return key


def encrypt_identity(value: str) -> bytes:
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(_key("identity_key_base64")).encrypt(nonce, value.encode(), None)


def decrypt_identity(value: bytes) -> str:
    return AESGCM(_key("identity_key_base64")).decrypt(value[:12], value[12:], None).decode()


def encrypt_identity_bytes(value: bytes) -> bytes:
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(_key("identity_key_base64")).encrypt(nonce, value, None)


def decrypt_identity_bytes(value: bytes) -> bytes:
    return AESGCM(_key("identity_key_base64")).decrypt(value[:12], value[12:], None)


def encrypt_exposure(value: str) -> bytes:
    nonce = secrets.token_bytes(12)
    return nonce + AESGCM(_key("exposure_key_base64")).encrypt(nonce, value.encode(), None)


def decrypt_exposure(value: bytes) -> str:
    return AESGCM(_key("exposure_key_base64")).decrypt(value[:12], value[12:], None).decode()


def exposure_lookup(normalized: str) -> str:
    """Keyed HMAC for safe lookup/deduplication of exposure emails, distinct from identity keys."""
    return hmac.new(_key("exposure_hmac_key_base64"), normalized.encode(), hashlib.sha256).hexdigest()


def phone_lookup(normalized: str) -> str:
    return hmac.new(_key("phone_hmac_key_base64"), normalized.encode(), hashlib.sha256).hexdigest()


def identity_lookup(normalized: str) -> str:
    return hmac.new(
        _key("phone_hmac_key_base64"), f"nid:{normalized}".encode(), hashlib.sha256
    ).hexdigest()


def totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_code(secret: str, at: int | None = None) -> str:
    counter = int(time.time() if at is None else at) // 30
    key = base64.b32decode(secret + "=" * (-len(secret) % 8))
    digest = hmac.new(key, struct.pack(">Q", counter), hashlib.sha1).digest()
    offset = digest[-1] & 15
    number = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{number % 1_000_000:06d}"


def verify_totp(secret: str, code: str) -> bool:
    return (
        len(code) == 6
        and code.isascii()
        and code.isdigit()
        and any(
            hmac.compare_digest(totp_code(secret, int(time.time()) + step * 30), code)
            for step in (-1, 0, 1)
        )
    )


def token() -> str:
    return secrets.token_urlsafe(32)


def token_hash(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def utcnow() -> datetime:
    return datetime.now(UTC)


def expiry(minutes: int) -> datetime:
    return utcnow() + timedelta(minutes=minutes)
