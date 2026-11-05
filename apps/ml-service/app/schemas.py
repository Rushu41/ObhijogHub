from datetime import datetime

from pydantic import BaseModel, Field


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
    human_review_state: str
    explanation: str


class TextOutput(BaseModel):
    suggestions: list[Suggestion]
    signals: list[str]
    warning: str
