import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import SeverityRule

ORDER = {"Low": 0, "Medium": 1, "High": 2, "Critical": 3}
CRITICAL = {
    "threat_to_life",
    "sextortion",
    "intimate_image",
    "sexual_deepfake",
    "under_18",
    "self_harm",
}
VALID_SIGNALS = CRITICAL | {"repeated_harassment", "doxxing", "account_hacking"}


def initial_severity(db: Session, signals: list[str]) -> str:
    if not set(signals) <= VALID_SIGNALS:
        raise ValueError("Unknown safety signal")
    severity = "Critical" if CRITICAL.intersection(signals) else "Low"
    rules = db.scalars(select(SeverityRule).where(SeverityRule.active.is_(True))).all()
    for rule in rules:
        if rule.signal in signals and ORDER[rule.severity] > ORDER[severity]:
            severity = rule.severity
    return severity


def serialise_signals(signals: list[str]) -> str:
    return json.dumps(sorted(set(signals)))
