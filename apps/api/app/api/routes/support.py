from fastapi import APIRouter
from sqlalchemy import select

from app.api.deps import DB
from app.models import SupportEntry

router = APIRouter(prefix="/support", tags=["support"])


@router.get("/directory")
def directory(db: DB):
    rows = db.scalars(
        select(SupportEntry).where(SupportEntry.active.is_(True)).order_by(SupportEntry.code)
    ).all()
    return {
        "items": [
            {
                "code": row.code,
                "name_en": row.name_en,
                "name_bn": row.name_bn,
                "phone": row.phone,
                "url": row.url,
                "source_url": row.source_url,
                "last_verified_at": row.last_verified_at,
            }
            for row in rows
        ]
    }
