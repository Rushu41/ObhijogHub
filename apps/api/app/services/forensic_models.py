"""Ask the team's own ML service for model-based forensic scores.

The evidence bytes go only to the configured internal ML service, never to a third-party API.
Any failure (unconfigured, unreachable, slow or a malformed reply) is reported as
"not_available", so forensic reports keep working without models.
"""

from typing import Any

import httpx

from app.core.config import settings
from app.services.analysis import MLUnavailable, _headers

MODEL_TIMEOUT_SECONDS = 90.0
CHECKS = {"image": ("face_swap", "ai_generated"), "audio": ("voice_clone",)}
STATUSES = (
    "completed",
    "not_available",
    "no_face",
    "not_photo",
    "no_speech",
    "unreadable",
    "failed",
)


def _unavailable(kind: str) -> dict[str, dict[str, Any]]:
    return {name: {"status": "not_available"} for name in CHECKS[kind]}


def _parse_check(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict) or raw.get("status") not in STATUSES:
        raise ValueError("invalid check")
    check: dict[str, Any] = {"status": raw["status"]}
    if raw["status"] == "completed":
        score = float(raw["score"])
        if not 0 <= score <= 1:
            raise ValueError("score out of range")
        items = int(raw.get("items_checked") or 0)
        if not 0 <= items <= 100:
            raise ValueError("items out of range")
        model = raw.get("model")
        check.update(
            score=score,
            items_checked=items,
            model=str(model)[:100] if isinstance(model, str) else None,
        )
    return check


def request_model_checks(content: bytes, kind: str) -> dict[str, dict[str, Any]]:
    config = settings()
    if not config.ml_service_url:
        return _unavailable(kind)
    try:
        response = httpx.post(
            config.ml_service_url.rstrip("/") + f"/v1/forensics/{kind}",
            content=content,
            headers={**_headers(), "Content-Type": "application/octet-stream"},
            timeout=MODEL_TIMEOUT_SECONDS,
        )
        if response.status_code == 422:
            return {name: {"status": "unreadable"} for name in CHECKS[kind]}
        response.raise_for_status()
        checks = response.json()["checks"]
        return {name: _parse_check(checks.get(name)) for name in CHECKS[kind]}
    except (httpx.HTTPError, MLUnavailable, KeyError, TypeError, ValueError, AttributeError):
        return _unavailable(kind)
