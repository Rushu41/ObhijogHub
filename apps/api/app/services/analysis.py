"""Optional, reviewer-triggered calls to the independent development ML service."""

from datetime import datetime

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import AbusePrediction, Case, StaffUser
from app.services.audit import append_audit


def analyze_case(db: Session, case: Case, reviewer: StaffUser) -> list[AbusePrediction]:
    config = settings()
    if not config.ml_service_url:
        raise RuntimeError("ML service is not configured")
    if config.app_env != "development" and not config.ml_internal_token:
        raise RuntimeError("ML service token is required outside development")
    headers = {"X-Internal-Token": config.ml_internal_token} if config.ml_internal_token else {}
    try:
        response = httpx.post(
            config.ml_service_url.rstrip("/") + "/v1/analyze/text",
            json={"text": case.description, "evidence_reference": f"case:{case.id}"},
            headers=headers,
            timeout=3,
        )
        response.raise_for_status()
        result = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise RuntimeError("ML service is unavailable") from exc
    predictions = []
    for suggestion in result.get("suggestions", []):
        row = AbusePrediction(
            case_id=case.id,
            label=suggestion["label"],
            confidence=float(suggestion["confidence"]),
            provider=suggestion["provider"],
            model_version=suggestion["model_version"],
            analyzed_at=datetime.fromisoformat(suggestion["analyzed_at"]),
            evidence_reference=suggestion["evidence_reference"],
            review_state="pending",
        )
        db.add(row)
        predictions.append(row)
    append_audit(db, "case.analysis_requested", case.id, reviewer.id)
    db.commit()
    return predictions
