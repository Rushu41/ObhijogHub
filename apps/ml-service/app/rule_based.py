"""Development heuristics only; scores are uncalibrated and not a release-quality model."""

import re
import unicodedata
from datetime import UTC, datetime

from app.schemas import Suggestion, TextOutput

MODEL = "rule-based-development"
VERSION = "0.1.0"

PATTERNS = {
    "threats": [r"\bkill\b", r"\bhurt you\b", r"মেরে ফেল", r"মারব"],
    "sexual_harassment": [r"যৌন হয়রানি", r"sexual harassment"],
    "abusive_comments": [r"গালি", r"abuse you", r"insult"],
    "impersonation": [r"fake profile", r"নকল আইডি", r"ভুয়া আইডি"],
    "hacking": [r"hacked my account", r"অ্যাকাউন্ট হ্যাক"],
    "cyberstalking": [r"stalking", r"অনুসরণ করছে"],
}
PHONE = re.compile(r"(?<!\d)(?:\+?88)?01[3-9]\d{8}(?!\d)")
EMAIL = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.IGNORECASE)
NID_LIKE = re.compile(r"(?<!\d)\d{10,17}(?!\d)")
MONEY = re.compile(r"\b(?:money|pay|send cash|bikash|bkash)\b|টাকা|বিকাশ", re.IGNORECASE)
LABELS = frozenset(PATTERNS) | {"doxxing", "sextortion"}
EXPOSE = re.compile(r"\b(?:expose|leak|publish)\b|ফাঁস|ছড়িয়ে", re.IGNORECASE)


def _normalise(value: str) -> str:
    # Bangla letters such as "য়" have precomposed and decomposed encodings; NFC makes the
    # text and the patterns use the same form so keyboard differences don't hide a match.
    return unicodedata.normalize("NFC", value)


def analyze(text: str, reference: str) -> TextOutput:
    text = _normalise(text)
    lowered = text.lower()
    labels: set[str] = set()
    signals: set[str] = set()
    for label, patterns in PATTERNS.items():
        if any(
            re.search(_normalise(pattern), lowered, flags=re.IGNORECASE)
            for pattern in patterns
        ):
            labels.add(label)
    if PHONE.search(text) or EMAIL.search(text) or NID_LIKE.search(text):
        labels.add("doxxing")
        signals.add("possible_personal_data_exposure")
    if MONEY.search(text) and EXPOSE.search(text):
        labels.add("sextortion")
        signals.add("possible_sextortion_pattern")
    if "threats" in labels:
        signals.add("possible_threat")
    timestamp = datetime.now(UTC)
    suggestions = [
        Suggestion(
            label=label,
            confidence=0.55,
            provider=MODEL,
            model_version=VERSION,
            analyzed_at=timestamp,
            evidence_reference=reference,
            human_review_state="pending",
            explanation="Keyword or pattern signal; human review required",
        )
        for label in sorted(labels)
    ]
    return TextOutput(
        suggestions=suggestions,
        signals=sorted(signals),
        warning="Development heuristics only. These are suggestions, not findings of fact.",
    )
