from datetime import UTC, datetime, timedelta

from app.models import AbuseCategory, LegalRule


def test_public_legal_references_return_current_official_catalog_only(http_client):
    client, sessions = http_client
    source = "https://bdlaws.minlaw.gov.bd/act-print-1710/section-print-57966.html"
    now = datetime.now(UTC)
    with sessions() as db:
        active = AbuseCategory(slug="sextortion", name_en="Sextortion", name_bn="সেক্সটর্শন")
        archived = AbuseCategory(slug="archived", name_en="Archived", name_bn="পুরোনো", active=False)
        db.add_all([active, archived])
        db.flush()

        def rule(category, title, *, url=source, version=1, **overrides):
            values = {
                "effective_from": now - timedelta(days=1),
                "review_date": now,
                "legal_reviewer_signoff": "Private reviewer field",
                "active": True,
            }
            values.update(overrides)
            return LegalRule(
                category_id=category.id,
                title_en=title,
                title_bn="ধারা ২৫",
                source_url=url,
                version=version,
                **values,
            )

        db.add_all(
            [
                rule(active, "Old title"),
                rule(active, "Current title", version=2),
                rule(active, "Future version", version=3, effective_from=now + timedelta(days=1)),
                rule(active, "Inactive", version=4, active=False),
                rule(archived, "Archived category"),
                rule(active, "Spoofed hostname", url="https://bdlaws.minlaw.gov.bd.example/x"),
                rule(active, "Credentials in source", url="https://name@bdlaws.minlaw.gov.bd/x"),
                rule(active, "Unencrypted", url="http://bdlaws.minlaw.gov.bd/x"),
            ]
        )
        db.commit()

    response = client.get("/api/v1/support/legal-references")
    assert response.status_code == 200
    assert response.json() == {
        "items": [
            {
                "category_slug": "sextortion",
                "title_en": "Current title",
                "title_bn": "ধারা ২৫",
                "source_url": source,
            }
        ]
    }
