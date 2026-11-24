"""Optional, reviewer-triggered calls to the independent development ML service.

The ML service is never required: report creation, tracking and review all work when it is
unconfigured, slow, or down. Every stored prediction is a versioned suggestion awaiting a
human decision; nothing here changes a case's status, severity or category.
"""

from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import AbusePrediction, Case, StaffUser
from app.services.audit import append_audit

ANALYZE_TIMEOUT_SECONDS = 3.0
HEALTH_TIMEOUT_SECONDS = 2.0
MAX_SUGGESTIONS = 20
MAX_TEXT_CHARS = 5000
REVIEW_STATES = ("confirmed", "dismissed")


class MLUnavailable(RuntimeError):
    """The ML service is unconfigured, unreachable, or returned an unusable response."""


def _headers() -> dict[str, str]:
    config = settings()
    if config.app_env != "development" and not config.ml_internal_token:
        raise MLUnavailable("ML service token is required outside development")
    return {"X-Internal-Token": config.ml_internal_token} if config.ml_internal_token else {}


def _bounded_str(value: Any, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError("invalid string field")
    return value.strip()


def _parse_suggestion(raw: Any) -> dict[str, Any]:
    if not isinstance(raw, dict):
        raise TypeError("suggestion must be an object")
    confidence = float(raw["confidence"])
    if not 0 <= confidence <= 1:
        raise ValueError("confidence out of range")
    analyzed_at = datetime.fromisoformat(_bounded_str(raw["analyzed_at"], 64))
    if analyzed_at.tzinfo is None:
        analyzed_at = analyzed_at.replace(tzinfo=UTC)
    return {
        "label": _bounded_str(raw["label"], 80),
        "confidence": confidence,
        "provider": _bounded_str(raw["provider"], 100),
        "model_version": _bounded_str(raw["model_version"], 60),
        "analyzed_at": analyzed_at,
        "evidence_reference": _bounded_str(raw["evidence_reference"], 100),
    }


def parse_suggestions(result: Any) -> list[dict[str, Any]]:
    """Validate an untrusted ML response; raise MLUnavailable rather than storing junk."""
    try:
        if not isinstance(result, dict) or not isinstance(result.get("suggestions"), list):
            raise TypeError("missing suggestions list")
        items = result["suggestions"]
        if len(items) > MAX_SUGGESTIONS:
            raise ValueError("too many suggestions")
        return [_parse_suggestion(item) for item in items]
    except (KeyError, TypeError, ValueError) as exc:
        raise MLUnavailable("ML service returned an invalid response") from exc


def analyze_case(db: Session, case: Case, reviewer: StaffUser) -> list[AbusePrediction]:
    config = settings()
    if not config.ml_service_url:
        raise MLUnavailable("ML service is not configured")
    headers = _headers()
    try:
        response = httpx.post(
            config.ml_service_url.rstrip("/") + "/v1/analyze/text",
            json={
                "text": case.description[:MAX_TEXT_CHARS],
                "evidence_reference": f"case:{case.id}",
            },
            headers=headers,
            timeout=ANALYZE_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        result = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise MLUnavailable("ML service is unavailable") from exc
    suggestions = parse_suggestions(result)
    predictions = []
    for suggestion in suggestions:
        row = AbusePrediction(case_id=case.id, review_state="pending", **suggestion)
        db.add(row)
        predictions.append(row)
    append_audit(db, "case.analysis_requested", case.id, reviewer.id)
    db.commit()
    return predictions


def ml_status() -> dict[str, Any]:
    """Report whether the optional ML service is configured and reachable, with its version."""
    config = settings()
    status: dict[str, Any] = {
        "configured": bool(config.ml_service_url),
        "available": False,
        "provider": None,
        "model_version": None,
        "decisional": False,
        "note": "Suggestions only; a human reviewer makes every decision.",
    }
    if not config.ml_service_url:
        return status
    try:
        response = httpx.get(
            config.ml_service_url.rstrip("/") + "/health",
            headers=_headers(),
            timeout=HEALTH_TIMEOUT_SECONDS,
        )
        response.raise_for_status()
        body = response.json()
    except (httpx.HTTPError, ValueError, MLUnavailable):
        return status
    if isinstance(body, dict) and body.get("status") == "ok":
        status["available"] = True
        status["provider"] = str(body.get("provider") or "")[:100] or None
        status["model_version"] = str(body.get("model_version") or "")[:60] or None
    return status


def review_prediction(
    db: Session, case: Case, prediction_id: str, reviewer: StaffUser, state: str
) -> AbusePrediction:
    """Record a reviewer's judgement of one suggestion. It never changes the case itself."""
    if state not in REVIEW_STATES:
        raise ValueError("Review state must be confirmed or dismissed")
    row = db.scalar(
        select(AbusePrediction).where(
            AbusePrediction.id == prediction_id, AbusePrediction.case_id == case.id
        )
    )
    if row is None:
        raise LookupError("Prediction not found")
    if row.review_state == state and row.reviewer_id == reviewer.id:
        return row  # Repeating the same judgement is a no-op.
    row.review_state = state
    row.reviewer_id = reviewer.id
    append_audit(db, f"prediction.{state}", row.id, reviewer.id)
    db.commit()
    return row
