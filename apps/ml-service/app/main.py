import hmac

from fastapi import FastAPI, Header, HTTPException

from app.config import settings
from app.rule_based import analyze
from app.schemas import TextInput, TextOutput

app = FastAPI(title="Obhijughub ML development service", version="0.1.0")


@app.get("/health")
async def health():
    return {"status": "ok", "provider": "rule-based-development"}


@app.post("/v1/analyze/text", response_model=TextOutput)
async def analyze_text(
    payload: TextInput, x_internal_token: str | None = Header(default=None)
):
    required = settings().ml_internal_token
    if settings().app_env != "development" and not required:
        raise HTTPException(503, "Internal token is not configured")
    if required and not hmac.compare_digest(x_internal_token or "", required):
        raise HTTPException(401, "Internal authentication required")
    return analyze(payload.text, payload.evidence_reference)
