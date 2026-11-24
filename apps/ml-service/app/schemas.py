from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

SCHEMA_VERSION = "1"


class TextInput(BaseModel):
    text: str = Field(min_length=1, max_length=5000)
    evidence_reference: str = Field(min_length=1, max_length=100)


class Suggestion(BaseModel):
    label: str
    confidence: float = Field(ge=0, le=1)
    provider: str
    model_version: str
    analyzed_at: datetime
    evidence_reference: str
    human_review_state: Literal["pending"]
    explanation: str


class TextOutput(BaseModel):
    schema_version: str = SCHEMA_VERSION
    suggestions: list[Suggestion]
    signals: list[str]
    warning: str


class HealthOutput(BaseModel):
    status: Literal["ok"]
    provider: str
    model_version: str
    schema_version: str
    labels: list[str]
    decisional: Literal[False]
    note: str
