import hmac

from fastapi import FastAPI, Header, HTTPException

from app.config import settings
from app.rule_based import LABELS, MODEL, VERSION, analyze
from app.schemas import SCHEMA_VERSION, HealthOutput, TextInput, TextOutput

app = FastAPI(title="Obhijughub ML development service", version=VERSION)


@app.get("/health", response_model=HealthOutput)
async def health():
    return HealthOutput(
        status="ok",
        provider=MODEL,
        model_version=VERSION,
        schema_version=SCHEMA_VERSION,
        labels=sorted(LABELS),
        decisional=False,
        note="Development keyword heuristics; uncalibrated suggestions for human review only.",
    )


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
