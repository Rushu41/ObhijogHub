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
