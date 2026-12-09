import hashlib
import json
from io import BytesIO

from PIL import Image, ImageFilter
from sqlalchemy import select

from app.core.config import settings
from app.models import AuditLog
from app.services.forensics import DISCLAIMER_BN, DISCLAIMER_EN, analyse_image, error_level_map
from tests.test_http import _anonymous_case, _case_id, _staff_headers

VERDICT_WORDS = ("is fake", "is real", "is genuine", "is authentic", "forged")


def _jpeg(image: Image.Image, quality: int, exif: Image.Exif | None = None) -> bytes:
    buffer = BytesIO()
    image.save(buffer, format="JPEG", quality=quality, exif=exif.tobytes() if exif else b"")
    return buffer.getvalue()


def _photo(width: int = 640, height: int = 480) -> Image.Image:
    noise = (
        Image.effect_noise((width, height), 40).convert("RGB").filter(ImageFilter.GaussianBlur(2))
    )
    gradient = Image.linear_gradient("L").resize((width, height))
    return Image.merge("RGB", [noise.getchannel(0), gradient, noise.getchannel(2)])


def _camera_exif(**extra) -> Image.Exif:
    exif = Image.Exif()
    exif[271] = "Samsung"
    exif[272] = "SM-A515F"
    exif[306] = "2026:11:01 10:00:00"
    exif.get_ifd(0x8769)[36867] = "2026:11:01 10:00:00"
    for tag, value in extra.items():
        exif[int(tag.removeprefix("t"))] = value
    return exif


def _report(content: bytes, media_type: str = "image/jpeg") -> dict:
    return analyse_image(content, media_type, hashlib.sha256(content).hexdigest())


def _codes(report: dict) -> list[str]:
    return [reason["code"] for reason in report["reasons"]]


def _assert_wording(report: dict) -> None:
    # The disclaimer itself says the output is not proof either way; everything else must
    # avoid real-or-fake language.
    text = json.dumps(report, ensure_ascii=False)
    text = text.replace(DISCLAIMER_EN, "").replace(DISCLAIMER_BN, "").lower()
    assert not any(word in text for word in VERDICT_WORDS)
    assert report["reasons"], "every output carries at least one reason"
    assert "not proof" in report["summary_en"]
    assert "প্রমাণ নয়" in report["summary_bn"]


def test_untouched_camera_photo_shows_few_signs_with_a_reason():
    report = _report(_jpeg(_photo(), 85, _camera_exif()))
    assert report["risk"]["level"] == "few_signs" and report["risk"]["score"] < 20
    assert _codes(report)[0] == "no_signs"
    assert report["checks"]["metadata"]["camera_data_present"] is True
    _assert_wording(report)


def test_editor_metadata_and_date_mismatch_are_explained_in_bangla():
    exif = Image.Exif()
    exif[305] = "Adobe Photoshop 25.0 (Windows)"
    exif[306] = "2026:11:05 18:30:00"
    exif.get_ifd(0x8769)[36867] = "2026:11:01 10:00:00"
    report = _report(_jpeg(_photo(), 92, exif))
    codes = _codes(report)
    assert {"editor_software", "date_mismatch", "camera_missing"} <= set(codes)
    assert report["risk"]["level"] == "notable_signs"
    assert "Photoshop" in report["summary_en"] and "Photoshop" in report["summary_bn"]
    assert "ছবি সম্পাদনার অ্যাপ" in report["summary_bn"]
    _assert_wording(report)


def test_pasted_region_raises_error_level_reason():
    base = Image.open(BytesIO(_jpeg(_photo(), 70)))
    patch = Image.open(BytesIO(_jpeg(Image.effect_noise((200, 150), 90).convert("RGB"), 98)))
    spliced = base.copy()
    spliced.paste(patch, (220, 160))
    report = _report(_jpeg(spliced, 85, _camera_exif()))
    assert "ela_strong" in _codes(report)
    assert report["checks"]["error_level"]["reliable_for_format"] is True
    untouched = _report(_jpeg(base, 85, _camera_exif()))
    assert not {"ela_strong", "ela_moderate"} & set(_codes(untouched))


def test_location_is_flagged_but_never_returned():
    exif = _camera_exif()
    gps = exif.get_ifd(0x8825)
    gps[1] = "N"
    gps[2] = (23.0, 47.0, 12.0)
    report = _report(_jpeg(_photo(), 85, exif))
    assert report["checks"]["metadata"]["location_data_present"] is True
    assert "location_present" in _codes(report)
    text = json.dumps(report)
    assert "23.0" not in text and "47.0" not in text


def test_screenshot_png_without_metadata_is_not_penalised():
    buffer = BytesIO()
    Image.new("RGB", (360, 640), "#eeeeee").save(buffer, format="PNG")
    report = _report(buffer.getvalue(), "image/png")
    assert report["risk"]["score"] == 0
    assert "no_metadata" in _codes(report)
    assert report["checks"]["error_level"]["reliable_for_format"] is False
    assert report["checks"]["face_swap"]["status"] == "not_available"
    assert report["checks"]["ai_generated"]["status"] == "not_available"
    assert report["checks"]["reverse_search"]["status"] == "manual"


def test_non_images_are_not_applicable_and_error_map_is_png():
    report = analyse_image(b"%PDF-1.4", "application/pdf", "0" * 64)
    assert report["applicable"] is False and report["risk"] is None and report["reasons"]
    error_map = error_level_map(_jpeg(_photo(), 85))
    assert error_map.startswith(b"\x89PNG")


def test_forensics_http_flow_is_scoped_and_audited(http_client, monkeypatch, tmp_path):
    client, sessions = http_client
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    created = _anonymous_case(client)
    creds = {"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]}
    exif = Image.Exif()
    exif[305] = "Snapseed 2.0"
    content = _jpeg(_photo(), 90, exif)
    upload = client.post(
        "/api/v1/evidence/upload",
        data={**creds, "approved": "true"},
        files={"file": ("photo.jpg", content, "image/jpeg")},
    )
    assert upload.status_code == 201, upload.text
    assert upload.json()["forensics_available"] is True
    evidence_id = upload.json()["evidence_id"]

    victim = client.post(f"/api/v1/evidence/{evidence_id}/forensics", json=creds)
    assert victim.status_code == 200, victim.text
    assert "editor_software" in _codes(victim.json())
    wrong = {**creds, "passphrase": "wrong words entirely"}
    assert client.post(f"/api/v1/evidence/{evidence_id}/forensics", json=wrong).status_code == 401
    other = _anonymous_case(client)
    other_creds = {"complaint_id": other["complaint_id"], "passphrase": other["passphrase"]}
    assert (
        client.post(f"/api/v1/evidence/{evidence_id}/forensics", json=other_creds).status_code
        == 404
    )
    error_map = client.post(f"/api/v1/evidence/{evidence_id}/forensics/error-map", json=creds)
    assert error_map.status_code == 200 and error_map.content.startswith(b"\x89PNG")
    assert error_map.headers["cache-control"] == "no-store"
    copy = client.post(f"/api/v1/evidence/{evidence_id}/sanitised", json=creds)
    assert copy.status_code == 200
    assert not Image.open(BytesIO(copy.content)).getexif()

    case_id = _case_id(sessions, created["complaint_id"])
    base = f"/api/v1/review/cases/{case_id}/evidence/{evidence_id}/forensics"
    assert client.get(base).status_code == 401
    reviewer = _staff_headers(client, sessions, "forensics@example.test", "reviewer")
    listed = client.get(f"/api/v1/review/cases/{case_id}/evidence", headers=reviewer).json()
    assert listed["items"][0]["forensics_available"] is True
    staff = client.get(base, headers=reviewer)
    assert staff.status_code == 200 and staff.json()["risk"]["score"] > 0
    assert client.post(f"{base}/error-map", headers=reviewer).status_code == 200
    missing = f"/api/v1/review/cases/{case_id}/evidence/missing/forensics"
    assert client.get(missing, headers=reviewer).status_code == 404

    with sessions() as db:
        actions = db.scalars(select(AuditLog.action).where(AuditLog.entity_id == evidence_id)).all()
        staff_runs = db.scalars(
            select(AuditLog).where(
                AuditLog.entity_id == evidence_id,
                AuditLog.action == "evidence.forensics_run",
                AuditLog.actor_id.is_not(None),
            )
        ).all()
    assert actions.count("evidence.forensics_run") == 2
    assert actions.count("evidence.forensics_map_viewed") == 2
    assert "evidence.victim_sanitised_copy" in actions
    assert len(staff_runs) == 1


# Step 2: model-based checks (face swap, AI-generated image, voice clone) and audio evidence.


def _wav(seconds: float = 1.0, tag: bytes = b"") -> bytes:
    import wave

    buffer = BytesIO()
    with wave.open(buffer, "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        audio.setframerate(8000)
        audio.writeframes(b"\x00\x10" * int(8000 * seconds))
    return buffer.getvalue() + tag


def test_model_scores_become_explained_reasons_never_verdicts():
    from app.services.forensics import analyse_image as analyse

    content = _jpeg(_photo(), 85, _camera_exif())
    report = analyse(
        content,
        "image/jpeg",
        hashlib.sha256(content).hexdigest(),
        model_results={
            "face_swap": {"status": "completed", "score": 0.92, "items_checked": 1},
            "ai_generated": {"status": "completed", "score": 0.31},
        },
    )
    reasons = {reason["code"]: reason for reason in report["reasons"]}
    assert reasons["face_swap"]["weight"] == 30 and "0.92" in reasons["face_swap"]["en"]
    assert "make mistakes" in reasons["face_swap"]["en"]
    assert reasons["ai_generated"]["weight"] == 0 and "few" in reasons["ai_generated"]["en"]
    assert report["risk"]["level"] == "some_signs"
    assert report["checks"]["face_swap"]["status"] == "completed"
    _assert_wording(report)
    missing = _report(content)
    assert missing["checks"]["face_swap"]["status"] == "not_available"
    assert missing["checks"]["ai_generated"]["note_bn"]


def test_audio_voice_clone_warning():
    from app.services.forensics import analyse_audio

    plain = _wav()
    unchecked = analyse_audio(plain, "audio/wav", hashlib.sha256(plain).hexdigest())
    assert unchecked["risk"]["level"] == "not_checked"
    assert "score" not in unchecked["summary_en"].split("\n")[1]
    assert {"not_checked", "voice_clone_unavailable"} <= set(_codes(unchecked))
    tagged = _wav(tag=b"LIST\x1a\x00\x00\x00INFOISFT\x0e\x00\x00\x00ElevenLabs v2\x00")
    named = analyse_audio(tagged, "audio/wav", "0" * 64)
    assert "voice_tool_named" in _codes(named) and named["risk"]["level"] == "some_signs"
    cloned = analyse_audio(
        plain,
        "audio/wav",
        "0" * 64,
        {"voice_clone": {"status": "completed", "score": 0.95, "items_checked": 1}},
    )
    # A voice score alone reaches "some signs" at most; a named voice tool adds to it.
    assert cloned["risk"]["level"] == "some_signs"
    both = analyse_audio(
        tagged,
        "audio/wav",
        "0" * 64,
        {"voice_clone": {"status": "completed", "score": 0.95, "items_checked": 1}},
    )
    assert both["risk"]["level"] == "notable_signs"
    assert "রেকর্ডিংটি" in cloned["summary_bn"] and "recording" in cloned["summary_en"]
    _assert_wording(cloned)
    quiet = analyse_audio(
        plain, "audio/wav", "0" * 64, {"voice_clone": {"status": "completed", "score": 0.1}}
    )
    assert quiet["risk"]["level"] == "few_signs" and _codes(quiet)[0] == "no_signs"
    # A low score never reads as proof the voice is genuine, and people get steps to check it.
    assert "does not show the voice is real" in quiet["checks"]["voice_clone"]["note_en"]
    assert len(quiet["checks"]["voice_guidance"]["steps_bn"]) == 5
    silent = analyse_audio(plain, "audio/wav", "0" * 64, {"voice_clone": {"status": "no_speech"}})
    assert silent["risk"]["level"] == "not_checked"
    assert "No clear speech" in silent["checks"]["voice_clone"]["note_en"]


def test_model_thresholds_and_skipped_checks():
    image = _jpeg(_photo(), 90, _camera_exif())

    def run(face_swap):
        return analyse_image(
            image, "image/jpeg", "0" * 64, None, {"face_swap": face_swap, "ai_generated": None}
        )

    # The face-swap model gave real portraits up to 0.73 in the trial, so 0.75 adds nothing.
    for score, weight in ((0.75, 0), (0.85, 15), (0.95, 30)):
        check = run({"status": "completed", "score": score})["checks"]["face_swap"]
        assert check["findings"][0]["weight"] == weight
    drawn = run({"status": "not_photo"})["checks"]["face_swap"]
    assert drawn["status"] == "not_photo" and drawn["findings"] == []
    assert "drawn" in drawn["note_en"]


def test_model_client_validates_untrusted_replies(monkeypatch):
    import httpx

    from app.services import forensic_models

    monkeypatch.setenv("ML_SERVICE_URL", "")
    settings.cache_clear()
    assert forensic_models.request_model_checks(b"x", "audio") == {
        "voice_clone": {"status": "not_available"}
    }
    monkeypatch.setenv("ML_SERVICE_URL", "http://ml.internal.test")
    monkeypatch.setenv("APP_ENV", "development")
    settings.cache_clear()
    replies = []

    def fake_post(url, **kwargs):
        assert url == "http://ml.internal.test/v1/forensics/image"
        assert kwargs["headers"]["Content-Type"] == "application/octet-stream"
        status, body = replies.pop(0)
        if status is None:
            raise httpx.ConnectError("down")
        return httpx.Response(status, json=body, request=httpx.Request("POST", url))

    monkeypatch.setattr(forensic_models.httpx, "post", fake_post)
    good = {
        "checks": {
            "face_swap": {"status": "no_face"},
            "ai_generated": {
                "status": "completed",
                "score": 0.7,
                "items_checked": 1,
                "model": "detector",
            },
        }
    }
    replies.extend(
        [
            (200, good),
            (200, {"checks": {"face_swap": {"status": "completed", "score": 3}}}),
            (422, {}),
            (None, None),
        ]
    )
    parsed = forensic_models.request_model_checks(b"x", "image")
    assert parsed["face_swap"] == {"status": "no_face"}
    assert parsed["ai_generated"]["score"] == 0.7 and parsed["ai_generated"]["model"] == "detector"
    assert (
        forensic_models.request_model_checks(b"x", "image")["face_swap"]["status"]
        == "not_available"
    )
    assert (
        forensic_models.request_model_checks(b"x", "image")["ai_generated"]["status"]
        == "unreadable"
    )
    assert (
        forensic_models.request_model_checks(b"x", "image")["face_swap"]["status"]
        == "not_available"
    )
    settings.cache_clear()


def test_audio_signatures_are_checked():
    from app.services.evidence import _valid_content, normalise_media_type

    assert _valid_content("audio/mpeg", b"ID3\x04\x00rest")
    assert _valid_content("audio/mpeg", b"\xff\xfb\x90\x00")
    assert not _valid_content("audio/mpeg", b"<html>")
    assert _valid_content("audio/wav", _wav())
    assert not _valid_content("audio/wav", b"RIFF\x00\x00\x00\x00AVI ")
    assert _valid_content("audio/ogg", b"OggS\x00\x02")
    assert _valid_content("audio/mp4", b"\x00\x00\x00\x20ftypM4A ")
    assert normalise_media_type("audio/x-m4a") == "audio/mp4"
    assert normalise_media_type("audio/mp3") == "audio/mpeg"


def test_audio_evidence_http_flow(http_client, monkeypatch, tmp_path):
    client, sessions = http_client
    monkeypatch.setenv("EVIDENCE_STORAGE_DIR", str(tmp_path))
    settings.cache_clear()
    created = _anonymous_case(client)
    creds = {"complaint_id": created["complaint_id"], "passphrase": created["passphrase"]}
    fake = client.post(
        "/api/v1/evidence/upload",
        data={**creds, "approved": "true"},
        files={"file": ("voice.wav", b"not really audio", "audio/wav")},
    )
    assert fake.status_code == 400
    upload = client.post(
        "/api/v1/evidence/upload",
        data={**creds, "approved": "true"},
        files={"file": ("voice.wav", _wav(), "audio/x-wav")},
    )
    assert upload.status_code == 201, upload.text
    body = upload.json()
    assert body["media_type"] == "audio/wav"
    assert body["forensics_available"] is True and body["sanitised_copy_available"] is False
    report = client.post(f"/api/v1/evidence/{body['evidence_id']}/forensics", json=creds)
    assert report.status_code == 200
    assert report.json()["risk"]["level"] == "not_checked"
    assert report.json()["checks"]["voice_clone"]["status"] == "not_available"
    error_map = client.post(
        f"/api/v1/evidence/{body['evidence_id']}/forensics/error-map", json=creds
    )
    assert error_map.status_code == 409
    case_id = _case_id(sessions, created["complaint_id"])
    reviewer = _staff_headers(client, sessions, "audio@example.test", "reviewer")
    staff = client.get(
        f"/api/v1/review/cases/{case_id}/evidence/{body['evidence_id']}/forensics", headers=reviewer
    )
    assert staff.status_code == 200 and staff.json()["media_type"] == "audio/wav"
