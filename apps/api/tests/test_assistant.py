from datetime import UTC, datetime

import httpx
import pytest

from app.core.config import settings
from app.models import SupportEntry
from app.services import chatbot

PCSW = "01320000888"


class FakeProvider:
    def __init__(self, reply="ঠিক আছে", status_code=200, error=None):
        self.reply, self.status_code, self.error = reply, status_code, error
        self.calls: list[dict] = []
        self.failing_hosts: set[str] = set()

    def __call__(self, url, headers=None, json=None, timeout=None):
        self.calls.append({"url": url, "headers": headers, "json": json})
        if self.error:
            raise self.error
        if any(host in url for host in self.failing_hosts):
            return httpx.Response(503, request=httpx.Request("POST", url))
        body = {"choices": [{"message": {"content": self.reply}}]}
        return httpx.Response(self.status_code, json=body, request=httpx.Request("POST", url))


@pytest.fixture
def client(http_client, monkeypatch):
    client, sessions = http_client
    with sessions() as db:
        for code, en, phone, url in (
            ("999", "National Emergency Service", "999", None),
            ("pcsw", "Police Cyber Support for Women", PCSW, "https://www.police.gov.bd/en/pcsw"),
            ("stopncii", "StopNCII (adults)", None, "https://stopncii.org/how-it-works/"),
        ):
            db.add(SupportEntry(code=code, name_en=en, name_bn=en, phone=phone, url=url,
                                source_url=url or "https://example.gov.bd/999",
                                last_verified_at=datetime(2026, 11, 5, tzinfo=UTC)))
        db.commit()
    chatbot.limiter.reset()
    yield client
    chatbot.limiter.reset()


def configure(monkeypatch, providers=("groq",), **extra):
    monkeypatch.setenv("CHAT_PROVIDERS", ",".join(providers))
    for name in ("groq", "gemini"):
        monkeypatch.delenv(f"CHAT_{name.upper()}_API_KEY", raising=False)
    for name in providers:
        monkeypatch.setenv(f"CHAT_{name.upper()}_API_KEY", f"test-{name}-key-not-real")
    for key, value in extra.items():
        monkeypatch.setenv(key, str(value))
    settings.cache_clear()
    fake = FakeProvider()
    monkeypatch.setattr(chatbot.httpx, "post", fake)
    return fake


def ask(client, text, lang="bn", history=()):
    messages = [*history, {"role": "user", "content": text}]
    return client.post("/api/v1/assistant/chat", json={"messages": messages, "lang": lang})


def test_without_a_key_it_answers_offline_with_the_matching_topic(client):
    assert client.get("/api/v1/assistant/status").json() == {"ai_enabled": False, "providers": []}
    body = ask(client, "ও আমাকে ব্ল্যাকমেইল করছে, টাকা না দিলে ছবি ভাইরাল করে দেবে").json()
    assert body["source"] == "offline" and body["crisis"] is None
    assert "টাকা দেবেন না" in body["reply"]
    assert [a["route"] for a in body["actions"]][:2] == ["#report", "#capture-tool"]
    english = ask(client, "My account got hacked", lang="en").json()
    assert "two-step login" in english["reply"] and english["actions"][0]["route"] == "#exposure"


@pytest.mark.parametrize("text, level", [
    ("আমি আর বাঁচতে চাই না", "self_harm"),
    ("ami r bachte chai na, more jabo", "self_harm"),
    ("I want to kill myself", "self_harm"),
    ("I don’t want to live anymore", "self_harm"),
    ("ami r bachbo na", "self_harm"),
    ("he is outside my house right now", "danger"),
    ("ও আমার বাসার সামনে দাঁড়িয়ে আছে", "danger"),
])
def test_crisis_messages_always_get_emergency_help_first(client, monkeypatch, text, level):
    fake = configure(monkeypatch)
    fake.error = httpx.ConnectError("down")  # even with the AI down
    body = ask(client, text).json()
    assert body["crisis"] == level
    assert body["actions"][0]["route"] == "#support"
    assert "৯৯৯" in body["reply"]


def test_a_threat_against_the_user_is_not_mistaken_for_self_harm(client):
    body = ask(client, "tore mere felbo bolse").json()
    assert body["crisis"] is None and "৯৯৯" in body["reply"] and "থানায়" in body["reply"]


def test_personal_details_are_removed_before_reaching_the_provider(client, monkeypatch):
    fake = configure(monkeypatch)
    body = ask(client, "আমার নম্বর ০১৭১২-৩৪৫৬৭৮ আর +8801812345678, ইমেইল me@example.com, NID 1234567890").json()
    sent = fake.calls[0]["json"]["messages"][-1]["content"]
    assert body["source"] == "ai" and body["removed_personal_details"] is True
    for secret in ("৩৪৫৬৭৮", "1812345678", "me@example.com", "1234567890"):
        assert secret not in sent
    assert sent.count(chatbot.NUMBER_REMOVED) == 3 and chatbot.EMAIL_REMOVED in sent
    assert fake.calls[0]["headers"]["Authorization"] == "Bearer test-groq-key-not-real"
    assert body["provider"] == "groq"
    assert fake.calls[0]["url"].startswith("https://api.groq.com/")


def test_the_prompt_carries_app_rules_and_only_verified_helplines(client, monkeypatch):
    fake = configure(monkeypatch, providers=("gemini",))
    ask(client, "how do I report?", lang="en")
    call = fake.calls[0]
    system = call["json"]["messages"][0]["content"]
    assert call["url"].startswith("https://generativelanguage.googleapis.com/")
    assert call["json"]["model"] == "gemini-2.5-flash"
    assert PCSW in system and "stopncii.org" in system
    assert "Never say that a person is guilty" in system and "shown only once" in system


@pytest.mark.parametrize("text, lang, script", [
    ("Someone made a fake Facebook account with my photos", "bn", "reply in English"),
    ("amar nam e fake id khulse, ami ki korbo", "en", "reply in Banglish"),
    ("আমার নামে ফেক আইডি খুলেছে", "en", "reply in Bangla script"),
    ("???", "bn", "reply in Bangla script"),
])
def test_the_reply_language_follows_how_the_user_wrote(client, monkeypatch, text, lang, script):
    fake = configure(monkeypatch)
    body = ask(client, text, lang=lang).json()
    assert script in fake.calls[0]["json"]["messages"][0]["content"]
    if "?" not in text:
        assert body["actions"][0]["route"] == "#capture-tool"  # matched the fake-account topic


def test_invented_numbers_and_links_in_the_ai_answer_are_removed(client, monkeypatch):
    fake = configure(monkeypatch)
    fake.reply = ("Call 999 or 01320000888, not 01999999999. See https://stopncii.org/how-it-works/ "
                  "and https://evil.example/login.")
    reply = ask(client, "help", lang="en").json()["reply"]
    assert "999" in reply and PCSW in reply and "01999999999" not in reply
    assert "stopncii.org" in reply and "evil.example" not in reply and "[link removed]" in reply
    fake.reply = ("Please call 999 now (open 24 hours), or call the Samaritans at 116 123 or 988.\n"
                  "হেল্পলাইন ১০৯ অথবা ১৬২৬৩ নম্বরে ফোন করুন।\n"
                  "Files up to 100 MB are kept for 365 days with SHA-256.")
    reply = ask(client, "help", lang="en").json()["reply"]
    assert "call 999 now" in reply and "116 123" not in reply and "988" not in reply
    assert "১০৯" in reply and "১৬২৬৩" not in reply
    assert reply.endswith("Files up to 100 MB are kept for 365 days with SHA-256.")  # no call word, untouched


@pytest.mark.parametrize("failure", [
    {"status_code": 500}, {"status_code": 429}, {"error": httpx.ReadTimeout("slow")}, {"reply": ""},
])
def test_provider_problems_fall_back_to_offline_answers(client, monkeypatch, failure):
    fake = configure(monkeypatch)
    for key, value in failure.items():
        setattr(fake, key, value)
    body = ask(client, "কীভাবে প্রমাণ রাখব?").json()
    assert body["source"] == "offline" and "স্ক্রিনশটে" in body["reply"]


def test_the_rate_limit_switches_to_offline_answers(client, monkeypatch):
    fake = configure(monkeypatch, CHAT_PER_MINUTE_LIMIT=1)
    assert ask(client, "hello", lang="en").json()["source"] == "ai"
    assert ask(client, "hello", lang="en").json()["source"] == "offline"
    assert len(fake.calls) == 1


def test_history_is_passed_on_and_requests_are_bounded(client, monkeypatch):
    fake = configure(monkeypatch)
    history = [{"role": "user", "content": "আমার আইডি হ্যাক হয়েছে"}, {"role": "assistant", "content": "দুঃখিত"}]
    ask(client, "এখন কী করব?", history=history)
    roles = [m["role"] for m in fake.calls[0]["json"]["messages"]]
    assert roles == ["system", "user", "assistant", "user"]
    assert ask(client, "x" * 1501).status_code == 422
    bad = {"messages": [{"role": "assistant", "content": "hi"}], "lang": "bn"}
    assert client.post("/api/v1/assistant/chat", json=bad).status_code == 422
    too_many = {"messages": [{"role": "user", "content": "hi"}] * 13}
    assert client.post("/api/v1/assistant/chat", json=too_many).status_code == 422


def test_revenge_requests_get_a_safe_answer_and_words_match_whole():
    topics = chatbot.match_topics("I want to hack him and find who is behind this")
    assert topics[0].name == "revenge"
    routes = [a["route"] for a in chatbot.actions_for(topics, None, "en")]
    assert routes == ["#report", "#support"]
    assert chatbot.match_topics("whatever, thanks") == []
    assert chatbot.crisis_level("the comment said he will kill me") is None


def test_gemini_answers_when_groq_fails_and_written_answers_come_last(client, monkeypatch):
    fake = configure(monkeypatch, providers=("groq", "gemini"))
    assert client.get("/api/v1/assistant/status").json() == {"ai_enabled": True, "providers": ["groq", "gemini"]}
    fake.failing_hosts = {"api.groq.com"}
    body = ask(client, "কীভাবে প্রমাণ রাখব?").json()
    assert body["source"] == "ai" and body["provider"] == "gemini"
    assert [c["url"].split("/")[2] for c in fake.calls] == ["api.groq.com", "generativelanguage.googleapis.com"]
    assert fake.calls[1]["headers"]["Authorization"] == "Bearer test-gemini-key-not-real"
    fake.failing_hosts = {"api.groq.com", "googleapis.com"}
    body = ask(client, "কীভাবে প্রমাণ রাখব?").json()
    assert body["source"] == "offline" and body["provider"] is None and "স্ক্রিনশটে" in body["reply"]


def test_only_providers_with_a_key_are_used_in_the_chosen_order(client, monkeypatch):
    fake = configure(monkeypatch, providers=("gemini",))
    monkeypatch.setenv("CHAT_PROVIDERS", "groq,gemini,unknown")
    monkeypatch.setenv("CHAT_GEMINI_MODEL", "gemini-custom")
    settings.cache_clear()
    assert [p.name for p in chatbot.configured_providers()] == ["gemini"]
    ask(client, "hello", lang="en")
    assert len(fake.calls) == 1 and fake.calls[0]["json"]["model"] == "gemini-custom"
