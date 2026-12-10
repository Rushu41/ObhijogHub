from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes.admin import router as admin_router
from app.api.routes.assistant import router as assistant_router
from app.api.routes.cases import router as cases_router
from app.api.routes.citizens import router as citizens_router
from app.api.routes.evidence import router as evidence_router
from app.api.routes.exposure import router as exposure_router
from app.api.routes.police import router as police_router
from app.api.routes.review import router as review_router
from app.api.routes.staff import router as staff_router
from app.api.routes.support import router as support_router
from app.api.routes.witness import router as witness_router
from app.core.config import settings

app = FastAPI(title="Obhijughub API", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings().allowed_frontend_origins(),
    allow_methods=["GET", "POST", "PUT"],
    allow_headers=["Authorization", "Content-Type"],
)
app.include_router(cases_router, prefix="/api/v1")
app.include_router(citizens_router, prefix="/api/v1")
app.include_router(witness_router, prefix="/api/v1")
app.include_router(staff_router, prefix="/api/v1")
app.include_router(evidence_router, prefix="/api/v1")
app.include_router(review_router, prefix="/api/v1")
app.include_router(admin_router, prefix="/api/v1")
app.include_router(police_router, prefix="/api/v1")
app.include_router(support_router, prefix="/api/v1")
app.include_router(exposure_router, prefix="/api/v1")
app.include_router(assistant_router, prefix="/api/v1")


@app.get("/api/v1/health")
async def health():
    return {"status": "ok", "mode": "student prototype"}
