"""Shared, database-backed global rate limiting for outbound provider calls.

The free XposedOrNot community API is rate limited per source IP, shared
across every running instance of this backend. There is no Redis in this
repository, so the limiter uses a row-per-request ledger in PostgreSQL with
an advisory lock, the same coordination pattern already used for the audit
chain and the review-escalation sweep. On SQLite (used only in tests) the
lock is a no-op; tests run a single process so this is still correct.
"""

from datetime import timedelta

from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.security import utcnow
from app.models import ProviderRequestLog

RATE_LIMIT_ADVISORY_KEY = 1938480


class RateLimitExceeded(RuntimeError):
    """A conservative, locally configured application limit was reached.

    This is distinct from the provider's own HTTP 429, which is handled
    separately when the outbound request is actually made.
    """


def _count_since(db: Session, provider: str, endpoint: str, since) -> int:
    return db.scalar(
        select(func.count()).select_from(ProviderRequestLog).where(
            ProviderRequestLog.provider == provider,
            ProviderRequestLog.endpoint == endpoint,
            ProviderRequestLog.requested_at >= since,
        )
    ) or 0


def reserve_request(
    db: Session,
    provider: str,
    endpoint: str,
    *,
    per_second_limit: int,
    hourly_limit: int,
    daily_limit: int,
) -> None:
    """Record one outbound request slot, or raise if a local limit would be exceeded.

    Must be called inside the same transaction as the outbound call so the
    reservation and the limit check are atomic across concurrent instances.
    """
    if db.bind and db.bind.dialect.name == "postgresql":
        db.execute(text(f"SELECT pg_advisory_xact_lock({RATE_LIMIT_ADVISORY_KEY})"))
    now = utcnow()
    if _count_since(db, provider, endpoint, now - timedelta(seconds=1)) >= per_second_limit:
        raise RateLimitExceeded("Too many requests to this provider right now. Try again shortly.")
    if _count_since(db, provider, endpoint, now - timedelta(hours=1)) >= hourly_limit:
        raise RateLimitExceeded("The hourly limit for this check has been reached. Try again later.")
    if _count_since(db, provider, endpoint, now - timedelta(days=1)) >= daily_limit:
        raise RateLimitExceeded("The daily limit for this check has been reached. Try again tomorrow.")
    db.add(ProviderRequestLog(provider=provider, endpoint=endpoint, requested_at=now))
    db.commit()
