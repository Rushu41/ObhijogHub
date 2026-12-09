import io
import wave

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import media
from app.config import settings
from app.main import app


@pytest.fixture(autouse=True)
def clean_settings(monkeypatch):
    for name in (
        "FACE_SWAP_MODEL_PATH",
        "AI_IMAGE_MODEL_PATH",
        "VOICE_CLONE_MODEL_PATH",
    ):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("ML_INTERNAL_TOKEN", "")
    monkeypatch.setenv("APP_ENV", "development")
    settings.cache_clear()
    yield
    settings.cache_clear()


def _png() -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", (96, 96), "teal").save(buffer, format="PNG")
    return buffer.getvalue()


def _wav(seconds: float, rate: int = 8000, channels: int = 2) -> bytes:
    samples = (
        np.sin(np.linspace(0, 440 * seconds * 2 * np.pi, int(rate * seconds))) * 9000
    )
    frames = np.repeat(samples.astype("<i2")[:, None], channels, axis=1).tobytes()
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as audio:
        audio.setnchannels(channels)
        audio.setsampwidth(2)
        audio.setframerate(rate)
        audio.writeframes(frames)
    return buffer.getvalue()


def _fake_models(monkeypatch, fake: float | dict[str, float]):
    """Configure every model and score inputs with fixed values (per model folder if a dict)."""
    for name in (
        "FACE_SWAP_MODEL_PATH",
        "AI_IMAGE_MODEL_PATH",
        "VOICE_CLONE_MODEL_PATH",
    ):
        monkeypatch.setenv(name, "detector")
    settings.cache_clear()
    monkeypatch.setattr(media, "load", lambda kind, path: object())
    seen = {}

    def classify(kind, path, inputs):
        seen[kind] = inputs
        score = fake[path] if isinstance(fake, dict) else fake
        return [
            [{"label": "Fake", "score": score}, {"label": "Real", "score": 1 - score}]
        ] * len(inputs)

    monkeypatch.setattr(media, "classify", classify)
    return seen


def test_label_mapping_reads_common_detectors_and_rejects_unknown_labels():
    assert (
        media.suspect_probability(
            [{"label": "Fake", "score": 0.8}, {"label": "Real", "score": 0.2}]
        )
        == 0.8
    )
    assert (
        media.suspect_probability(
            [{"label": "artificial", "score": 0.3}, {"label": "human", "score": 0.7}]
        )
        == 0.3
    )
    assert (
        media.suspect_probability(
            [{"label": "spoof", "score": 0.6}, {"label": "bonafide", "score": 0.4}]
        )
        == 0.6
    )
    assert media.suspect_probability([{"label": "human_not_ai", "score": 0.9}]) == 0.0
    with pytest.raises(media.ModelUnavailable):
        media.suspect_probability(
            [{"label": "LABEL_0", "score": 0.5}, {"label": "LABEL_1", "score": 0.5}]
        )
    assert (
        media.suspect_probability(
            [{"label": "LABEL_1", "score": 0.7}], override="label_1"
        )
        == 0.7
    )


def test_unconfigured_models_report_not_available():
    checks = media.analyse_image(_png())
    assert checks["face_swap"] == {
        "status": "not_available",
        "reason": "not_configured",
    }
    assert checks["ai_generated"]["status"] == "not_available"
    assert media.analyse_audio(_wav(2))["voice_clone"]["status"] == "not_available"


def test_pickle_only_model_folders_are_refused(tmp_path):
    (tmp_path / "pytorch_model.bin").write_bytes(b"not loaded")
    with pytest.raises(media.ModelUnavailable, match="safetensors"):
        media._pipeline("image-classification", str(tmp_path))


def test_image_checks_use_configured_models(monkeypatch):
    seen = _fake_models(monkeypatch, 0.91)
    checks = media.analyse_image(_png())
    assert checks["ai_generated"]["status"] == "completed"
    assert checks["ai_generated"]["score"] == 0.91
    assert checks["face_swap"]["status"] in ("completed", "no_face")
    assert len(seen["ai_generated"]) == 1


def test_audio_is_decoded_to_mono_16khz_windows(monkeypatch):
    samples = media.decode_audio(_wav(3))
    assert samples.dtype == np.float32 and abs(len(samples) - 48000) <= 1
    seen = _fake_models(monkeypatch, 0.2)
    result = media.analyse_audio(_wav(25))["voice_clone"]
    assert result["status"] == "completed" and result["score"] == 0.2
    assert result["items_checked"] == 3 and result["seconds_checked"] == 25.0
    assert all(window["sampling_rate"] == 16000 for window in seen["voice_clone"])
    assert media.analyse_audio(_wav(0.2))["voice_clone"]["status"] == "unreadable"
    assert (
        media.analyse_audio(b"RIFF0000WAVEjunk")["voice_clone"]["status"]
        == "unreadable"
    )


def test_failed_inference_is_reported_not_guessed(monkeypatch):
    _fake_models(monkeypatch, 0.5)

    def broken(kind, path, inputs):
        raise RuntimeError("boom")

    monkeypatch.setattr(media, "classify", broken)
    assert media.analyse_image(_png())["ai_generated"] == {
        "status": "failed",
        "reason": "inference_error",
    }


def test_http_forensics_endpoint(monkeypatch):
    client = TestClient(app)
    ok = client.post("/v1/forensics/image", content=_png())
    assert ok.status_code == 200 and ok.json()["decisional"] is False
    assert set(ok.json()["checks"]) == {"face_swap", "ai_generated"}
    assert (
        client.post("/v1/forensics/image", content=b"not an image").status_code == 422
    )
    assert client.post("/v1/forensics/video", content=_png()).status_code == 422
    assert client.post("/v1/forensics/audio", content=b"").status_code == 400
    monkeypatch.setenv("ML_INTERNAL_TOKEN", "internal-test-token")
    settings.cache_clear()
    assert client.post("/v1/forensics/image", content=_png()).status_code == 401
    allowed = client.post(
        "/v1/forensics/audio",
        content=_wav(2),
        headers={"X-Internal-Token": "internal-test-token"},
    )
    assert allowed.status_code == 200 and "voice_clone" in allowed.json()["checks"]
    status = client.get(
        "/v1/forensics/status", headers={"X-Internal-Token": "internal-test-token"}
    )
    assert status.json()["models"]["voice_clone"]["configured"] is False


def test_face_crops_fall_back_when_the_detector_is_missing(monkeypatch):
    import sys
    import types

    monkeypatch.setitem(sys.modules, "cv2", types.ModuleType("cv2"))
    image = Image.new("RGB", (64, 64))
    crops, detected = media.face_crops(image)
    assert crops == [image] and detected is False


def _textured(size: int = 160) -> Image.Image:
    rng = np.random.default_rng(3)
    return Image.fromarray(rng.integers(0, 255, (size, size, 3), dtype=np.uint8))


def test_drawn_faces_skip_the_face_swap_model(monkeypatch):
    seen = _fake_models(monkeypatch, 0.7)
    drawn = Image.new("RGB", (160, 160), "#e0b090")
    monkeypatch.setattr(media, "face_crops", lambda image: ([drawn], True))
    assert media.analyse_image(_png())["face_swap"] == {
        "status": "not_photo",
        "reason": "faces_look_drawn",
    }
    assert "face_swap" not in seen
    photo = _textured()
    monkeypatch.setattr(media, "face_crops", lambda image: ([drawn, photo], True))
    result = media.analyse_image(_png())["face_swap"]
    assert result["status"] == "completed" and seen["face_swap"] == [photo]


def test_noise_and_silence_are_not_scored_as_voices(monkeypatch):
    seen = _fake_models(monkeypatch, 0.9)
    rate = 16000
    noise = np.random.default_rng(1).standard_normal(rate * 3) * 0.1
    for samples in (np.zeros(rate * 3), noise):
        buffer = io.BytesIO()
        with wave.open(buffer, "wb") as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(rate)
            audio.writeframes((samples * 32767).astype("<i2").tobytes())
        result = media.analyse_audio(buffer.getvalue())["voice_clone"]
        assert result == {"status": "no_speech", "reason": "no_speech_found"}
    assert "voice_clone" not in seen


def test_several_models_must_agree(monkeypatch):
    _fake_models(monkeypatch, {"first": 0.1, "second": 0.8})
    import os

    monkeypatch.setenv("VOICE_CLONE_MODEL_PATH", os.pathsep.join(["first", "second"]))
    settings.cache_clear()
    result = media.analyse_audio(_wav(3))["voice_clone"]
    assert result["score"] == 0.1 and result["highest_score"] == 0.8
    assert result["model_scores"] == {
        "first": 0.1,
        "second": 0.8,
    }
    assert result["model"] == "first + second"
