"""Optional local forensic models for images and audio. Suggestions only, never a verdict.

Weights are loaded only from local folders that the operator configured, only in safetensors
format, with Hugging Face offline mode on. Evidence never leaves this service and nothing is
downloaded while a request runs. When a model, its libraries or its files are missing, the
check reports "not_available" instead of guessing.

Checks:
- face_swap: a face-swap (deepfake) image classifier, run on each detected face.
- ai_generated: a classifier for images made entirely by AI generators.
- voice_clone: an audio classifier for cloned or computer-generated speech.
"""

from __future__ import annotations

import io
import logging
import os
import re
import threading
import wave
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import settings

logger = logging.getLogger(__name__)

MEDIA_SCHEMA_VERSION = "media-1"
MAX_IMAGE_PIXELS = 25_000_000
MAX_FACES = 3
FACE_MARGIN = 0.25
MIN_FACE_SIDE = 64
AUDIO_RATE = 16_000
AUDIO_WINDOW_SECONDS = 10
AUDIO_MAX_WINDOWS = 6
AUDIO_MIN_SECONDS = 0.5
# Gates that keep models away from input they were never trained on. Calibrated in December 2026
# on public-domain portraits, StyleGAN faces, a drawing, LibriSpeech speech, neural and classic
# text-to-speech, white noise and silence (see docs/media-forensics.md). Photo faces measured at
# most 29% flat with at least 360 colours; the drawing was 94% flat with 98 colours. Speech
# frames had spectral flatness below 0.04; white noise was 0.56 and silence had no energy.
PHOTO_MAX_FLAT = 0.6
PHOTO_MIN_COLOURS = 200
SPEECH_FRAME = 512
SPEECH_MIN_RMS = 0.003
SPEECH_MAX_FLATNESS = 0.3
SPEECH_MIN_VOICED = 0.2

# Label words used by common open-source detectors. A label counts as "genuine" first, so a
# label such as "human_not_ai" is never read as suspect.
SUSPECT_WORDS = {
    "fake",
    "deepfake",
    "artificial",
    "ai",
    "generated",
    "synthetic",
    "spoof",
    "spoofed",
    "manipulated",
    "swapped",
    "cloned",
    "tts",
}
GENUINE_WORDS = {
    "real",
    "human",
    "bonafide",
    "bona",
    "authentic",
    "genuine",
    "original",
    "natural",
}


@dataclass(frozen=True)
class ModelSpec:
    task: str
    path_setting: str
    label_setting: str


SPECS = {
    "face_swap": ModelSpec(
        "image-classification", "face_swap_model_path", "face_swap_suspect_label"
    ),
    "ai_generated": ModelSpec(
        "image-classification", "ai_image_model_path", "ai_image_suspect_label"
    ),
    "voice_clone": ModelSpec(
        "audio-classification", "voice_clone_model_path", "voice_clone_suspect_label"
    ),
}


class ModelUnavailable(RuntimeError):
    """The model is not configured, its files are missing, or its libraries are not installed."""


class UnreadableMedia(ValueError):
    """The bytes could not be decoded for a check."""


def _tokens(label: str) -> set[str]:
    return set(re.split(r"[^a-z0-9]+", label.lower())) - {""}


def suspect_probability(predictions: list[dict[str, Any]], override: str = "") -> float:
    """The probability mass a classifier gives to labels meaning fake, AI-made or spoofed."""
    total = 0.0
    recognised = False
    for prediction in predictions:
        label = str(prediction["label"])
        score = float(prediction["score"])
        if override:
            if label.lower() == override.lower():
                return min(1.0, max(0.0, score))
            continue
        tokens = _tokens(label)
        if tokens & GENUINE_WORDS:
            recognised = True
        elif tokens & SUSPECT_WORDS:
            recognised = True
            total += score
    if override or not recognised:
        raise ModelUnavailable("labels_not_recognised")
    return min(1.0, max(0.0, total))


def model_paths(kind: str) -> list[str]:
    """One or more model folders, separated like PATH (";" on Windows, ":" elsewhere)."""
    raw = str(getattr(settings(), SPECS[kind].path_setting) or "")
    return [part.strip() for part in raw.split(os.pathsep) if part.strip()]


def model_name(kind: str) -> str | None:
    names = [Path(path).name for path in model_paths(kind)]
    return " + ".join(names)[:100] if names else None


@lru_cache(maxsize=4)
def _pipeline(task: str, path: str):
    folder = Path(path)
    if not path or not folder.is_dir():
        raise ModelUnavailable("not_configured")
    if not any(folder.glob("*.safetensors")):
        raise ModelUnavailable("safetensors_weights_missing")
    os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["TRANSFORMERS_OFFLINE"] = "1"
    try:
        from transformers import pipeline
    except ImportError as exc:
        raise ModelUnavailable("model_libraries_missing") from exc
    return pipeline(
        task, model=str(folder), device=-1, model_kwargs={"use_safetensors": True}
    )


_inference_lock = threading.Lock()


def load(kind: str, path: str):
    return _pipeline(SPECS[kind].task, path)


def classify(kind: str, path: str, inputs: list[Any]) -> list[list[dict[str, Any]]]:
    """Run one configured classifier on each input. Tests replace this function."""
    classifier = load(kind, path)
    with _inference_lock:
        return [classifier(item, top_k=None) for item in inputs]


def _run(kind: str, inputs: list[Any], aggregate: str = "max") -> dict[str, Any]:
    """Score inputs with every configured model. The lowest model score is used, so a sign is
    reported only when all models agree; on the December 2026 trial no single voice model was
    safe alone, but two models agreeing flagged no real recording."""
    override = str(getattr(settings(), SPECS[kind].label_setting) or "")
    paths = model_paths(kind)
    if not paths:
        return {"status": "not_available", "reason": "not_configured"}
    per_model: dict[str, float] = {}
    highest = 0.0  # the highest score any model gave any item
    try:
        for path in paths:
            outputs = classify(kind, path, inputs)
            scores = [suspect_probability(output, override) for output in outputs]
            if not scores:
                return {"status": "failed", "reason": "no_output"}
            combined = max(scores) if aggregate == "max" else sum(scores) / len(scores)
            per_model[Path(path).name[:60]] = round(combined, 3)
            highest = max(highest, *scores)
    except ModelUnavailable as exc:
        return {"status": "not_available", "reason": str(exc)}
    except Exception:
        logger.exception("Forensic model %s failed", kind)
        return {"status": "failed", "reason": "inference_error"}
    return {
        "status": "completed",
        "score": min(per_model.values()),
        "highest_score": round(highest, 3),
        "items_checked": len(inputs),
        "model": model_name(kind),
        "model_scores": per_model,
    }


def _available(kind: str) -> dict[str, Any] | None:
    if not model_paths(kind):
        return {"status": "not_available", "reason": "not_configured"}
    try:
        for path in model_paths(kind):
            load(kind, path)
    except ModelUnavailable as exc:
        return {"status": "not_available", "reason": str(exc)}
    except Exception:
        logger.exception("Forensic model %s could not load", kind)
        return {"status": "failed", "reason": "load_error"}
    return None


def open_image(content: bytes) -> Image.Image:
    try:
        image = Image.open(io.BytesIO(content))
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise UnreadableMedia("image_too_large")
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise UnreadableMedia("image_unreadable") from exc
    return ImageOps.exif_transpose(image).convert("RGB")


def face_crops(image: Image.Image) -> tuple[list[Image.Image], bool]:
    """Crop the largest faces. Without OpenCV the whole image is checked instead."""
    try:
        import cv2
    except ImportError:
        return [image], False
    if not hasattr(cv2, "CascadeClassifier"):  # OpenCV 5 moved the Haar detector out.
        return [image], False
    grey = np.asarray(image.convert("L"))
    cascade = cv2.CascadeClassifier(
        cv2.data.haarcascades + "haarcascade_frontalface_default.xml"
    )
    faces = cascade.detectMultiScale(
        grey, scaleFactor=1.1, minNeighbors=5, minSize=(MIN_FACE_SIDE, MIN_FACE_SIDE)
    )
    ordered = sorted(
        (tuple(int(v) for v in face) for face in faces), key=lambda f: -f[2] * f[3]
    )
    crops = []
    for x, y, w, h in ordered[:MAX_FACES]:
        margin = int(FACE_MARGIN * max(w, h))
        crops.append(
            image.crop(
                (
                    max(0, x - margin),
                    max(0, y - margin),
                    min(image.width, x + w + margin),
                    min(image.height, y + h + margin),
                )
            )
        )
    return crops, True


def photo_texture(image: Image.Image) -> dict[str, float]:
    """How flat and how few-coloured an image is. Drawings and graphics score high and low."""
    small = np.asarray(image.convert("RGB").resize((128, 128)), dtype=np.int16)
    grey = small.mean(axis=2)
    gradient = (
        np.abs(np.diff(grey, axis=0))[:, :-1] + np.abs(np.diff(grey, axis=1))[:-1, :]
    )
    quantised = (small // 8).reshape(-1, 3)
    colours = len(
        np.unique(quantised[:, 0] * 1024 + quantised[:, 1] * 32 + quantised[:, 2])
    )
    return {"flat": float((gradient < 2).mean()), "colours": float(colours)}


def looks_like_photo(image: Image.Image) -> bool:
    texture = photo_texture(image)
    return texture["flat"] <= PHOTO_MAX_FLAT and texture["colours"] >= PHOTO_MIN_COLOURS


def analyse_image(content: bytes) -> dict[str, dict[str, Any]]:
    image = open_image(content)
    results = {"ai_generated": _run("ai_generated", [image])}
    unavailable = _available("face_swap")
    if unavailable:
        results["face_swap"] = unavailable
        return results
    crops, detected = face_crops(image)
    if detected and not crops:
        results["face_swap"] = {"status": "no_face", "reason": "no_face_found"}
        return results
    photos = [crop for crop in crops if looks_like_photo(crop)]
    if not photos:
        # The face-swap model was trained on photos; drawings and graphics give it noise.
        results["face_swap"] = {"status": "not_photo", "reason": "faces_look_drawn"}
    else:
        crops = photos
        results["face_swap"] = _run("face_swap", crops)
        results["face_swap"]["faces_detected"] = detected
    return results


def _read_wav(content: bytes) -> tuple[np.ndarray, int]:
    try:
        with wave.open(io.BytesIO(content)) as audio:
            width = audio.getsampwidth()
            channels = audio.getnchannels()
            rate = audio.getframerate()
            frames = audio.readframes(audio.getnframes())
    except (wave.Error, EOFError) as exc:
        raise UnreadableMedia("audio_unreadable") from exc
    if width == 1:
        data = (np.frombuffer(frames, dtype=np.uint8).astype(np.float32) - 128) / 128
    elif width == 2:
        data = np.frombuffer(frames, dtype="<i2").astype(np.float32) / 32768
    elif width == 4:
        data = np.frombuffer(frames, dtype="<i4").astype(np.float32) / 2147483648
    else:
        raise UnreadableMedia("audio_format_unsupported")
    return data.reshape(-1, channels), rate


def decode_audio(content: bytes) -> np.ndarray:
    """Mono 16 kHz samples from WAV, FLAC, OGG or MP3 (MP3 and OGG need soundfile)."""
    try:
        import soundfile
    except ImportError:
        data, rate = _read_wav(content)
    else:
        try:
            data, rate = soundfile.read(
                io.BytesIO(content), dtype="float32", always_2d=True
            )
        except Exception as exc:
            raise UnreadableMedia("audio_unreadable") from exc
    if not len(data) or rate <= 0:
        raise UnreadableMedia("audio_empty")
    mono = data.mean(axis=1)
    limit = rate * AUDIO_WINDOW_SECONDS * AUDIO_MAX_WINDOWS
    mono = mono[:limit]
    if len(mono) < rate * AUDIO_MIN_SECONDS:
        raise UnreadableMedia("audio_too_short")
    if rate != AUDIO_RATE:
        target = int(len(mono) * AUDIO_RATE / rate)
        mono = np.interp(
            np.linspace(0, len(mono) - 1, target), np.arange(len(mono)), mono
        )
    return mono.astype(np.float32)


def speech_stats(samples: np.ndarray) -> dict[str, float]:
    """Loudness and spectral flatness per frame. Noise is flat; speech is not; silence is quiet."""
    count = len(samples) // SPEECH_FRAME
    if not count:
        return {"voiced": 0.0, "rms": 0.0, "flatness": 1.0}
    frames = (
        samples[: count * SPEECH_FRAME].reshape(count, SPEECH_FRAME).astype(np.float64)
    )
    rms = np.sqrt((frames**2).mean(axis=1))
    power = np.abs(np.fft.rfft(frames * np.hanning(SPEECH_FRAME), axis=1)) ** 2 + 1e-12
    flatness = np.exp(np.log(power).mean(axis=1)) / power.mean(axis=1)
    voiced = (rms >= SPEECH_MIN_RMS) & (flatness <= SPEECH_MAX_FLATNESS)
    return {
        "voiced": float(voiced.mean()),
        "rms": float(np.median(rms)),
        "flatness": float(np.median(flatness)),
    }


def has_speech(samples: np.ndarray) -> bool:
    return speech_stats(samples)["voiced"] >= SPEECH_MIN_VOICED


def analyse_audio(content: bytes) -> dict[str, dict[str, Any]]:
    unavailable = _available("voice_clone")
    if unavailable:
        return {"voice_clone": unavailable}
    try:
        samples = decode_audio(content)
    except UnreadableMedia as exc:
        return {"voice_clone": {"status": "unreadable", "reason": str(exc)}}
    step = AUDIO_RATE * AUDIO_WINDOW_SECONDS
    pieces = [
        samples[start : start + step]
        for start in range(0, len(samples), step)
        if len(samples[start : start + step]) >= AUDIO_RATE * AUDIO_MIN_SECONDS
    ]
    # Only windows with speech are scored: the models give noise and silence random scores.
    speech = [piece for piece in pieces if has_speech(piece)]
    if not speech:
        return {"voice_clone": {"status": "no_speech", "reason": "no_speech_found"}}
    windows = [{"raw": piece, "sampling_rate": AUDIO_RATE} for piece in speech]
    result = _run("voice_clone", windows, aggregate="mean")
    if result["status"] == "completed":
        result["seconds_checked"] = round(len(samples) / AUDIO_RATE, 1)
    return {"voice_clone": result}


def status() -> dict[str, dict[str, Any]]:
    """Which model checks are configured. Loading is not attempted here."""
    return {
        kind: {"configured": bool(model_paths(kind)), "model": model_name(kind)}
        for kind in SPECS
    }
