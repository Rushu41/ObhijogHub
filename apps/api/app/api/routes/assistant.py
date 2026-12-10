"""Help assistant ("সহায়ক") routes. Open to everyone; nothing is stored. See docs/chatbot.md."""

from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select

from app.api.deps import DB
from app.models import SupportEntry
from app.services import chatbot

router = APIRouter(prefix="/assistant", tags=["assistant"])


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=1500)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(min_length=1, max_length=12)
    lang: Literal["bn", "en"] = "bn"

    @field_validator("messages")
    @classmethod
    def ends_with_user(cls, messages: list[ChatMessage]) -> list[ChatMessage]:
        if messages[-1].role != "user":
            raise ValueError("The last message must be from the user")
        return messages


def _directory(db: DB) -> list[dict[str, str | None]]:
    rows = db.scalars(
        select(SupportEntry).where(SupportEntry.active.is_(True)).order_by(SupportEntry.code)
    ).all()
    return [
        {"name_en": r.name_en, "name_bn": r.name_bn, "phone": r.phone, "url": r.url, "source_url": r.source_url}
        for r in rows
    ]


@router.get("/status")
def status():
    providers = [provider.name for provider in chatbot.configured_providers()]
    return {"ai_enabled": bool(providers), "providers": providers}


@router.post("/chat")
def chat(payload: ChatRequest, db: DB):
    result = chatbot.answer(
        [(message.role, message.content) for message in payload.messages], payload.lang, _directory(db)
    )
    return {
        "reply": result.reply,
        "source": result.source,
        "crisis": result.crisis,
        "actions": result.actions,
        "removed_personal_details": result.removed_personal_details,
        "provider": result.provider,
    }
