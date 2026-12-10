"""Load sample Bangladesh references into the local demo catalog."""

import sys
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.engine import make_url

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "apps" / "api"))

from app.core.config import settings
from app.db.session import SessionLocal
from app.models import AbuseCategory, LegalRule

CYBER_ACT_EFFECTIVE = datetime(2026, 4, 10, tzinfo=UTC)
SECTION_25 = "https://bdlaws.minlaw.gov.bd/act-print-1710/section-print-57966.html"
REFERENCES = (
    (
        "sextortion",
        "Cyber Security Act, 2026 — Section 25",
        "সাইবার সুরক্ষা আইন, ২০২৬ — ধারা ২৫",
        SECTION_25,
        CYBER_ACT_EFFECTIVE,
    ),
    (
        "intimate_image_abuse",
        "Cyber Security Act, 2026 — Section 25",
        "সাইবার সুরক্ষা আইন, ২০২৬ — ধারা ২৫",
        SECTION_25,
        CYBER_ACT_EFFECTIVE,
    ),
    (
        "sexual_harassment",
        "Cyber Security Act, 2026 — Section 25",
        "সাইবার সুরক্ষা আইন, ২০২৬ — ধারা ২৫",
        SECTION_25,
        CYBER_ACT_EFFECTIVE,
    ),
    (
        "threats",
        "Penal Code, 1860 — Section 503 (criminal intimidation)",
        "দণ্ডবিধি, ১৮৬০ — ধারা ৫০৩ (অপরাধমূলক ভীতি প্রদর্শন)",
        "https://bdlaws.minlaw.gov.bd/act-11/section-3564.html",
        datetime(1860, 10, 6, tzinfo=UTC),
    ),
)


def main():
    config = settings()
    url = make_url(config.database_url)
    local = url.get_backend_name() == "sqlite" or url.host in {
        "localhost",
        "127.0.0.1",
        "::1",
    }
    if config.app_env != "development" or not local:
        raise SystemExit("Demo legal references require a local development database.")

    with SessionLocal() as db:
        category_ids = dict(
            db.execute(select(AbuseCategory.slug, AbuseCategory.id)).all()
        )
        if any(slug not in category_ids for slug, *_ in REFERENCES):
            raise SystemExit(
                "Run scripts/seed_demo_data.py to seed the categories first."
            )
        existing = set(
            db.execute(select(LegalRule.category_id, LegalRule.source_url)).all()
        )
        added = 0
        for slug, title_en, title_bn, source_url, effective_from in REFERENCES:
            category_id = category_ids[slug]
            if (category_id, source_url) in existing:
                continue
            db.add(
                LegalRule(
                    category_id=category_id,
                    title_en=title_en,
                    title_bn=title_bn,
                    source_url=source_url,
                    effective_from=effective_from,
                    review_date=datetime(2026, 12, 10, tzinfo=UTC),
                    legal_reviewer_signoff="Student demo source. Pending legal review.",
                )
            )
            added += 1
        db.commit()
    print(f"Added {added} demo legal references.")


if __name__ == "__main__":
    main()
