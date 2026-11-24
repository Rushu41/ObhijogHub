from app.rule_based import analyze


def test_no_invented_match():
    result = analyze("I need help with a report", "snippet-1")
    assert result.suggestions == []


def test_sextortion_is_only_a_suggestion():
    result = analyze("Pay money or I will expose the photo", "snippet-2")
    assert "sextortion" in [s.label for s in result.suggestions]
    assert all(
        s.human_review_state == "pending" and s.confidence < 1
        for s in result.suggestions
    )


def test_personal_data_is_not_returned():
    result = analyze("They posted 01712345678 online", "snippet-3")
    assert "doxxing" in [s.label for s in result.suggestions]
    assert "01712345678" not in result.model_dump_json()


def _labels(text: str) -> list[str]:
    return [s.label for s in analyze(text, "ref").suggestions]


def test_output_is_deterministic_and_versioned():
    from app.rule_based import LABELS, VERSION
    from app.schemas import SCHEMA_VERSION

    text = "He said he will kill me and made a fake profile"
    first, second = analyze(text, "ref"), analyze(text, "ref")
    assert [s.label for s in first.suggestions] == [s.label for s in second.suggestions]
    assert [s.label for s in first.suggestions] == ["impersonation", "threats"]
    assert first.schema_version == SCHEMA_VERSION
    assert all(s.model_version == VERSION and s.label in LABELS for s in first.suggestions)


def test_bangla_patterns_are_suggestions_not_findings():
    assert "threats" in _labels("সে বলেছে আমাকে মেরে ফেলবে")
    assert "impersonation" in _labels("আমার নামে ভুয়া আইডি খুলেছে")
    precomposed = "ভুয়া আইডি"
    decomposed = "ভুয়া আইডি"
    assert "impersonation" in _labels(precomposed)
    assert "impersonation" in _labels(decomposed)
    result = analyze("সে বলেছে আমাকে মেরে ফেলবে", "ref")
    assert "not findings of fact" in result.warning
    assert all("guilt" not in s.explanation.lower() for s in result.suggestions)


def test_health_reports_version_and_is_not_decisional():
    from fastapi.testclient import TestClient

    from app.main import app

    body = TestClient(app).get("/health").json()
    assert body["status"] == "ok" and body["decisional"] is False
    assert body["model_version"] and body["schema_version"]
    assert "threats" in body["labels"]


def test_analyze_requires_token_when_configured(monkeypatch):
    from fastapi.testclient import TestClient

    from app.config import settings
    from app.main import app

    monkeypatch.setenv("ML_INTERNAL_TOKEN", "test-internal-token")
    settings.cache_clear()
    try:
        client = TestClient(app)
        payload = {"text": "I will kill you", "evidence_reference": "ref"}
        assert client.post("/v1/analyze/text", json=payload).status_code == 401
        ok = client.post(
            "/v1/analyze/text",
            json=payload,
            headers={"X-Internal-Token": "test-internal-token"},
        )
        assert ok.status_code == 200 and ok.json()["suggestions"]
    finally:
        settings.cache_clear()
