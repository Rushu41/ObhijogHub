"""Domain ownership verification for exposure monitoring.

Verification proves ownership to OvijogHub only. It never issues or implies
an XposedOrNot domain API key; that requires a separately authorized
provider plan configured by an administrator (see xposedornot.py).
"""

import re
import secrets
from datetime import timedelta

import dns.exception
import dns.resolver
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import DomainVerification, MonitoredDomain
from app.services.audit import append_audit

TOKEN_PREFIX = "ovijoghub-verification="
TOKEN_TTL_HOURS = 72
DOMAIN_PATTERN = re.compile(
    r"^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$"
)


def normalize_domain(value: str) -> str:
    domain = value.strip().lower().rstrip(".")
    domain = re.sub(r"^https?://", "", domain).split("/")[0]
    if not DOMAIN_PATTERN.fullmatch(domain):
        raise ValueError("Enter a valid domain name, for example example.com")
    return domain


def register_domain(db: Session, citizen_id: str, domain: str) -> tuple[MonitoredDomain, str]:
    normalized = normalize_domain(domain)
    existing = db.scalar(
        select(MonitoredDomain).where(
            MonitoredDomain.domain == normalized, MonitoredDomain.status == "verified"
        )
    )
    if existing and existing.citizen_id != citizen_id:
        raise PermissionError("This domain is already verified by another account")
    row = db.scalar(
        select(MonitoredDomain).where(
            MonitoredDomain.citizen_id == citizen_id, MonitoredDomain.domain == normalized
        )
    )
    if row is None:
        row = MonitoredDomain(citizen_id=citizen_id, domain=normalized, status="pending")
        db.add(row)
        db.flush()
    raw_token = secrets.token_urlsafe(24)
    db.add(
        DomainVerification(
            domain_id=row.id, token=raw_token, expires_at=utcnow() + timedelta(hours=TOKEN_TTL_HOURS)
        )
    )
    append_audit(db, "exposure.domain_registered", row.id, citizen_id)
    db.commit()
    return row, raw_token


def regenerate_token(db: Session, domain_row: MonitoredDomain, citizen_id: str) -> str:
    if domain_row.citizen_id != citizen_id:
        raise PermissionError("Domain not found")
    raw_token = secrets.token_urlsafe(24)
    db.add(
        DomainVerification(
            domain_id=domain_row.id, token=raw_token,
            expires_at=utcnow() + timedelta(hours=TOKEN_TTL_HOURS),
        )
    )
    append_audit(db, "exposure.domain_token_regenerated", domain_row.id, citizen_id)
    db.commit()
    return raw_token


def _lookup_txt_records(domain: str) -> list[str]:
    try:
        answer = dns.resolver.resolve(domain, "TXT", lifetime=5.0)
    except (dns.exception.DNSException, OSError):
        return []
    records = []
    for item in answer:
        text = b"".join(item.strings) if hasattr(item, "strings") else str(item).encode()
        records.append(text.decode(errors="ignore").strip('"'))
    return records


def verify_domain(db: Session, domain_row: MonitoredDomain, citizen_id: str) -> bool:
    if domain_row.citizen_id != citizen_id:
        raise PermissionError("Domain not found")
    pending = db.scalar(
        select(DomainVerification)
        .where(DomainVerification.domain_id == domain_row.id, DomainVerification.verified_at.is_(None))
        .order_by(DomainVerification.created_at.desc())
    )
    if pending is None:
        raise ValueError("Request a verification token first")
    if pending.expires_at.replace(tzinfo=pending.expires_at.tzinfo or utcnow().tzinfo) <= utcnow():
        raise ValueError("This verification token expired. Regenerate a new one.")
    pending.attempts += 1
    records = _lookup_txt_records(domain_row.domain)
    expected = TOKEN_PREFIX + pending.token
    if expected not in records:
        db.commit()
        return False
    pending.verified_at = utcnow()
    domain_row.status = "verified"
    domain_row.verified_at = utcnow()
    append_audit(db, "exposure.domain_verified", domain_row.id, citizen_id)
    db.commit()
    return True
