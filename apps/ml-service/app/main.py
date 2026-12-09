import hmac
from typing import Literal

from fastapi import FastAPI, Header, HTTPException, Request
from fastapi.concurrency import run_in_threadpool

from app import media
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
    require_internal(x_internal_token)
    return analyze(payload.text, payload.evidence_reference)


def require_internal(token: str | None) -> None:
    required = settings().ml_internal_token
    if settings().app_env != "development" and not required:
        raise HTTPException(503, "Internal token is not configured")
    if required and not hmac.compare_digest(token or "", required):
        raise HTTPException(401, "Internal authentication required")


MAX_MEDIA_BYTES = 30 * 1024 * 1024


@app.get("/v1/forensics/status")
async def forensics_status(x_internal_token: str | None = Header(default=None)):
    require_internal(x_internal_token)
    return {
        "schema_version": media.MEDIA_SCHEMA_VERSION,
        "decisional": False,
        "models": media.status(),
    }


@app.post("/v1/forensics/{kind}")
async def forensics(
    kind: Literal["image", "audio"],
    request: Request,
    x_internal_token: str | None = Header(default=None),
):
    """Model scores for one evidence file. Bytes stay in memory and are never stored."""
    require_internal(x_internal_token)
    declared = request.headers.get("content-length", "")
    if declared.isdigit() and int(declared) > MAX_MEDIA_BYTES:
        raise HTTPException(413, "File is too large")
    content = await request.body()
    if not content:
        raise HTTPException(400, "Empty body")
    if len(content) > MAX_MEDIA_BYTES:
        raise HTTPException(413, "File is too large")
    analyse = media.analyse_image if kind == "image" else media.analyse_audio
    try:
        checks = await run_in_threadpool(analyse, content)
    except media.UnreadableMedia as exc:
        raise HTTPException(422, str(exc))
    return {
        "schema_version": media.MEDIA_SCHEMA_VERSION,
        "decisional": False,
        "checks": checks,
    }
