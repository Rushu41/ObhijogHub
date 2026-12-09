"""XposedOrNot provider adapter.

All outbound calls happen only on this backend; the browser never calls the
provider directly. Provider-specific parsing lives here so that adding
another breach-intelligence provider later does not require redesigning the
exposure module (see ExposureResultNormalizer / services/exposure.py).

Reference: https://xposedornot.com/api_doc
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import settings

EMAIL_CHECK_TIMEOUT_SECONDS = 5.0
DOMAIN_CHECK_TIMEOUT_SECONDS = 8.0


class ProviderUnavailable(RuntimeError):
    """The provider timed out, errored, or returned an unusable response."""


class ProviderRateLimited(RuntimeError):
    """The provider itself returned HTTP 429. Callers must not retry immediately."""


@dataclass(frozen=True)
class BreachSummary:
    name: str
    exposed_categories: tuple[str, ...]
    breach_date: str | None
    verified: bool | None
    reference_url: str | None


@dataclass(frozen=True)
class EmailCheckResult:
    breach_count: int
    breaches: tuple[BreachSummary, ...]
    raw_exposed_fields: tuple[str, ...]


def _as_list(value: Any) -> list[Any]:
    if value is None:
        return []
    if isinstance(value, list):
        return value
    return [value]


def _parse_breach_entry(entry: Any) -> BreachSummary:
    if isinstance(entry, str):
        return BreachSummary(name=entry[:200], exposed_categories=(), breach_date=None, verified=None, reference_url=None)
    if not isinstance(entry, dict):
        raise TypeError("breach entry must be an object or string")
    name = str(entry.get("breach") or entry.get("name") or entry.get("Source") or "Unknown source")[:200]
    categories = entry.get("xposed_data") or entry.get("exposed_data") or entry.get("details") or ""
    if isinstance(categories, str):
        category_list = tuple(part.strip() for part in categories.split(";") if part.strip())
    elif isinstance(categories, list):
        category_list = tuple(str(part).strip() for part in categories if str(part).strip())
    else:
        category_list = ()
    breach_date = entry.get("xposed_date") or entry.get("breach_date") or entry.get("date")
    verified = entry.get("verified")
    if isinstance(verified, str):
        verified = verified.strip().lower() in ("yes", "true", "1")
    reference = entry.get("references") or entry.get("reference") or entry.get("source_url")
    return BreachSummary(
        name=name,
        exposed_categories=category_list[:30],
        breach_date=str(breach_date)[:40] if breach_date else None,
        verified=verified if isinstance(verified, bool) else None,
        reference_url=str(reference)[:500] if reference else None,
    )


def parse_email_check_response(body: Any) -> EmailCheckResult:
    """Normalize the provider's check-email response into a small, safe shape.

    The provider's exact field names have varied across its own documentation
    revisions, so this parser is deliberately tolerant and never raises for an
    unexpected but well-formed "no breach" response.
    """
    if not isinstance(body, dict):
        raise TypeError("Unexpected provider response shape")
    if body.get("Error") or "not found" in str(body.get("Error", "")).lower():
        return EmailCheckResult(breach_count=0, breaches=(), raw_exposed_fields=())
    breach_container = body.get("breaches") or body.get("BreachesSummary") or []
    entries: list[Any] = []
    for group in _as_list(breach_container):
        entries.extend(_as_list(group) if isinstance(group, list) else [group])
    if not entries and isinstance(body.get("ExposedBreaches"), dict):
        entries = _as_list(body["ExposedBreaches"].get("breaches_details"))
    breaches = tuple(_parse_breach_entry(entry) for entry in entries if entry)
    exposed = body.get("exposedData") or body.get("ExposedData") or []
    raw_fields = tuple(str(field).strip() for field in _as_list(exposed) if str(field).strip())[:30]
    summary = body.get("BreachesSummary")
    count = body.get("breaches_count")
    if count is None and isinstance(summary, dict):
        count = summary.get("breaches_count")
    resolved_count = int(count) if isinstance(count, int | float) or (isinstance(count, str) and count.isdigit()) else len(breaches)
    return EmailCheckResult(
        breach_count=resolved_count,
        breaches=breaches,
        raw_exposed_fields=raw_fields,
    )


def check_email(email: str) -> EmailCheckResult:
    config = settings()
    if not config.xon_email_check_enabled:
        raise ProviderUnavailable("Email breach checking is currently disabled")
    url = f"{config.xon_base_url.rstrip('/')}/v1/check-email/{quote(email, safe='')}"
    params = {"details": "true"} if config.xon_email_check_details else None
    try:
        response = httpx.get(url, params=params, timeout=EMAIL_CHECK_TIMEOUT_SECONDS)
    except httpx.TimeoutException as exc:
        raise ProviderUnavailable("The breach provider timed out") from exc
    except httpx.HTTPError as exc:
        raise ProviderUnavailable("The breach provider is temporarily unavailable") from exc
    if response.status_code == 429:
        raise ProviderRateLimited("The breach provider rate limit was reached")
    if response.status_code == 404:
        return EmailCheckResult(breach_count=0, breaches=(), raw_exposed_fields=())
    if response.status_code >= 500:
        raise ProviderUnavailable("The breach provider is temporarily unavailable")
    if not response.is_success:
        raise ProviderUnavailable("The breach provider returned an unexpected response")
    try:
        body = response.json()
    except ValueError as exc:
        raise ProviderUnavailable("The breach provider returned an unreadable response") from exc
    try:
        return parse_email_check_response(body)
    except (TypeError, ValueError, KeyError) as exc:
        raise ProviderUnavailable("The breach provider returned an unexpected response") from exc


def domain_monitoring_available() -> bool:
    """True only when an administrator has configured an authorized domain plan."""
    config = settings()
    return config.xon_domain_monitoring_enabled and bool(config.xon_platform_api_key or config.xon_domain_api_key)


def check_domain(domain: str, api_key: str) -> dict[str, Any]:
    """Call the authorized XposedOrNot domain-breaches endpoint for one verified domain.

    This is gated behind domain_monitoring_available() and a per-domain API
    key; it is never reachable with the shared community email-check key.
    """
    config = settings()
    if not domain_monitoring_available():
        raise ProviderUnavailable("Domain monitoring is not authorized in this deployment")
    url = f"{config.xon_base_url.rstrip('/')}/v1/domain-breaches/"
    try:
        response = httpx.post(url, headers={"x-api-key": api_key}, timeout=DOMAIN_CHECK_TIMEOUT_SECONDS)
    except httpx.TimeoutException as exc:
        raise ProviderUnavailable("The breach provider timed out") from exc
    except httpx.HTTPError as exc:
        raise ProviderUnavailable("The breach provider is temporarily unavailable") from exc
    if response.status_code == 429:
        raise ProviderRateLimited("The breach provider rate limit was reached")
    if not response.is_success:
        raise ProviderUnavailable("The breach provider returned an unexpected response")
    try:
        return response.json()
    except ValueError as exc:
        raise ProviderUnavailable("The breach provider returned an unreadable response") from exc
