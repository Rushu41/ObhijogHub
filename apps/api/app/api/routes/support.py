from urllib.parse import urlsplit

from fastapi import APIRouter
from sqlalchemy import select

from app.api.deps import DB
from app.core.security import utcnow
from app.models import AbuseCategory, LegalRule, SupportEntry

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


def is_official_legal_url(value: str) -> bool:
    if "\\" in value or any(char.isspace() for char in value):
        return False
    try:
        url = urlsplit(value)
        return (
            url.scheme == "https"
            and (url.hostname or "").endswith(".gov.bd")
            and url.username is None
            and url.password is None
            and url.port in (None, 443)
        )
    except ValueError:
        return False


@router.get("/legal-references")
def legal_references(db: DB):
    # Send the public catalog so the web app can match categories without sending report data.
    rows = db.execute(
        select(AbuseCategory.slug, LegalRule.title_en, LegalRule.title_bn, LegalRule.source_url)
        .join(AbuseCategory, AbuseCategory.id == LegalRule.category_id)
        .where(
            AbuseCategory.active.is_(True),
            LegalRule.active.is_(True),
            LegalRule.effective_from <= utcnow(),
        )
        .order_by(AbuseCategory.slug, LegalRule.version.desc(), LegalRule.id)
    ).all()
    references = {}
    for slug, title_en, title_bn, source_url in rows:
        if is_official_legal_url(source_url):
            references.setdefault(
                (slug, source_url),
                {
                    "category_slug": slug,
                    "title_en": title_en,
                    "title_bn": title_bn,
                    "source_url": source_url,
                },
            )
    return {"items": list(references.values())}
