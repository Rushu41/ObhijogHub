"""Image forensics: signs of manipulation with reasons, never a real-or-fake verdict.

Every check here is a heuristic. The output is a risk score with plain reasons in Bangla
and English so a victim can show family or police why an image deserves a closer look.
Model-based checks (face swap, fully AI-generated images) are plugged in by the ML
service and report "not available" when it is not configured.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import UTC, datetime
from io import BytesIO
from statistics import median

from PIL import Image, ImageChops, ImageOps, UnidentifiedImageError

FORENSICS_VERSION = "image-forensics-1"
IMAGE_TYPES = ("image/jpeg", "image/png")
AUDIO_TYPES = ("audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4")
FORENSIC_TYPES = IMAGE_TYPES + AUDIO_TYPES
AUDIO_SCAN_BYTES = 256 * 1024
ELA_QUALITY = 90
ELA_GRID = 24
ELA_MAP_MAX_SIDE = 1200
XMP_SCAN_BYTES = 512 * 1024

# Apps whose name in metadata shows the file passed through an editor or an AI face tool.
EDITORS = (
    "photoshop",
    "lightroom",
    "gimp",
    "snapseed",
    "picsart",
    "canva",
    "facetune",
    "faceapp",
    "remini",
    "meitu",
    "pixelmator",
    "affinity photo",
    "paint.net",
    "fotor",
    "photopea",
    "pixlr",
    "inshot",
    "b612",
    "airbrush",
    "youcam",
)
DISCLAIMER_EN = (
    "These are signs worth looking into, not proof that the image is real or fake. "
    "Ask a qualified examiner before relying on them."
)
DISCLAIMER_BN = (
    "এগুলো খতিয়ে দেখার মতো লক্ষণ, ছবিটি আসল না নকল তার প্রমাণ নয়। "
    "এর ওপর নির্ভর করার আগে একজন দক্ষ পরীক্ষককে দেখান।"
)
LEVELS = {
    "few_signs": ("Few signs of manipulation found", "সম্পাদনার লক্ষণ খুব কম পাওয়া গেছে"),
    "some_signs": ("Some signs of manipulation found", "সম্পাদনার কিছু লক্ষণ পাওয়া গেছে"),
    "notable_signs": ("Notable signs of manipulation found", "সম্পাদনার উল্লেখযোগ্য লক্ষণ পাওয়া গেছে"),
    "not_checked": ("Not enough checks could run", "যথেষ্ট পরীক্ষা চালানো যায়নি"),
}
# Voice-generation tools whose names sometimes remain in audio file tags. Only names long enough
# not to appear by chance inside compressed audio data are listed.
VOICE_TOOLS = (
    "elevenlabs",
    "eleven labs",
    "resemble.ai",
    "resembleai",
    "play.ht",
    "playht",
    "speechify",
    "wellsaid",
    "overdub",
    "voicemod",
    "so-vits",
    "tortoise-tts",
    "coqui",
)
REVERSE_SEARCH_SERVICES = (
    {"name": "Google Lens", "url": "https://lens.google.com/"},
    {"name": "Bing Visual Search", "url": "https://www.bing.com/visualsearch"},
    {"name": "TinEye", "url": "https://tineye.com/"},
    {"name": "Yandex Images", "url": "https://yandex.com/images/"},
)
REVERSE_SEARCH_STEPS_EN = (
    "Download the copy without location data from your case page.",
    "Open one of the search sites below and upload that copy yourself.",
    "Look for older copies of the same picture or a version without the changed parts.",
    "Save links or screenshots of any matches and add them to your case.",
)
REVERSE_SEARCH_STEPS_BN = (
    "আপনার মামলার পাতা থেকে অবস্থানের তথ্য ছাড়া কপিটি নামিয়ে নিন।",
    "নিচের যেকোনো সার্চ সাইট খুলে নিজে সেই কপিটি আপলোড করুন।",
    "একই ছবির পুরোনো কপি বা পরিবর্তিত অংশ ছাড়া আসল সংস্করণ খুঁজুন।",
    "যা মিলবে তার লিংক বা স্ক্রিনশট সংরক্ষণ করে মামলায় যোগ করুন।",
)
# The voice models miss many computer voices (see docs/media-forensics.md), so every recording
# also gets steps people can take themselves.
VOICE_CHECK_STEPS_EN = (
    "Do not send money or codes because of this recording alone.",
    "Call the person back on a number you already know is theirs, not one from the message.",
    "Ask something only the real person would know, or agree a family code word.",
    (
        "Listen for flat or uneven feeling, odd breathing or cut-off words. These are weak hints "
        "only; good voice copies can sound natural."
    ),
    "Keep the original file and the sender's details, and note when you received it.",
)
VOICE_CHECK_STEPS_BN = (
    "শুধু এই রেকর্ডিং শুনে টাকা বা কোনো কোড পাঠাবেন না।",
    "বার্তায় দেওয়া নম্বরে নয়, আপনার জানা নম্বরে ব্যক্তিকে নিজে ফোন করুন।",
    "এমন কিছু জিজ্ঞেস করুন যা কেবল আসল ব্যক্তিই জানেন, বা পরিবারে একটি গোপন শব্দ ঠিক করে রাখুন।",
    (
        "অনুভূতিহীন বা অসমান স্বর, অদ্ভুত শ্বাস বা কাটা শব্দ খেয়াল করুন। এগুলো দুর্বল ইঙ্গিত মাত্র; "
        "ভালো নকল কণ্ঠ স্বাভাবিক শোনাতে পারে।"
    ),
    "মূল ফাইল ও প্রেরকের তথ্য রেখে দিন এবং কবে পেয়েছেন তা লিখে রাখুন।",
)
MODEL_CHECK_NOTE_EN = "This model-based check is not available on this server."
MODEL_CHECK_NOTE_BN = "এই মডেলভিত্তিক পরীক্ষা এই সার্ভারে চালু নেই।"


@dataclass(frozen=True)
class Finding:
    code: str
    weight: int
    en: str
    bn: str

    def as_dict(self) -> dict:
        return {"code": self.code, "weight": self.weight, "en": self.en, "bn": self.bn}


class ForensicsUnavailable(ValueError):
    """Raised when an image cannot be decoded for analysis."""


def _clean(value: object, limit: int = 60) -> str:
    text = value.decode("utf-8", "ignore") if isinstance(value, bytes) else str(value)
    return re.sub(r"[^\w .,()+\-/]", "", text).strip()[:limit]


def _parse_exif_time(value: object) -> datetime | None:
    if value is None:
        return None
    text = value.decode("ascii", "ignore") if isinstance(value, bytes) else str(value)
    try:
        return datetime.strptime(text.strip("\x00 ")[:19], "%Y:%m:%d %H:%M:%S")
    except ValueError:
        return None


def _xmp_text(content: bytes) -> str:
    head = content[:XMP_SCAN_BYTES]
    start = head.find(b"<x:xmpmeta")
    if start < 0:
        return ""
    end = head.find(b"</x:xmpmeta>", start)
    return head[start : end if end > 0 else start + 8192].decode("utf-8", "ignore")


def _editor_named(*texts: str) -> str | None:
    joined = " ".join(texts).lower()
    for editor in EDITORS:
        if editor in joined:
            return editor
    return None


def analyse_metadata(image: Image.Image, content: bytes, sealed_at: datetime | None) -> dict:
    """Read only what helps the question at hand. GPS values and serials are never returned."""
    exif = image.getexif()
    sub = exif.get_ifd(0x8769) if exif else {}
    software = _clean(exif.get(305, "") or image.info.get("Software", "") or "")
    make = _clean(exif.get(271, ""))
    model = _clean(exif.get(272, ""))
    modified = _parse_exif_time(exif.get(306)) if exif else None
    original = _parse_exif_time(sub.get(36867)) if sub else None
    has_gps = bool(exif and exif.get_ifd(0x8825))
    xmp = _xmp_text(content)
    creator = ""
    match = re.search(r'CreatorTool(?:="|>)([^"<]{1,80})', xmp)
    if match:
        creator = _clean(match.group(1))
    findings: list[Finding] = []
    editor = _editor_named(software, creator, xmp[:4000])
    if editor:
        shown = software or creator or editor
        findings.append(
            Finding(
                "editor_software",
                35,
                f"The file's metadata names an image-editing app ({shown}).",
                f"ফাইলের তথ্যে একটি ছবি সম্পাদনার অ্যাপের নাম আছে ({shown})।",
            )
        )
    if original and modified and abs((modified - original).total_seconds()) > 60:
        findings.append(
            Finding(
                "date_mismatch",
                15,
                "The photo was saved again after it was taken: the two dates in its metadata differ.",
                "ছবি তোলার পরে তা আবার সংরক্ষণ করা হয়েছে: মেটাডেটার দুটি তারিখ আলাদা।",
            )
        )
    if original and sealed_at and original.replace(tzinfo=UTC) > sealed_at.astimezone(UTC):
        findings.append(
            Finding(
                "future_capture_date",
                10,
                "The capture date in the metadata is later than the date the file was uploaded.",
                "মেটাডেটায় ছবি তোলার তারিখ ফাইল আপলোডের তারিখের পরে।",
            )
        )
    has_metadata = bool(exif) or bool(xmp) or bool(software)
    if has_metadata and (original or software) and not (make or model):
        findings.append(
            Finding(
                "camera_missing",
                10,
                "The metadata has other details but no camera make or model.",
                "মেটাডেটায় অন্য তথ্য থাকলেও ক্যামেরার নাম বা মডেল নেই।",
            )
        )
    if not has_metadata:
        findings.append(
            Finding(
                "no_metadata",
                5 if image.format == "JPEG" else 0,
                "The image has no metadata. That is normal for screenshots and images saved from "
                "social media, so this check could not tell much.",
                "ছবিতে কোনো মেটাডেটা নেই। স্ক্রিনশট বা সামাজিক মাধ্যম থেকে সংরক্ষণ করা ছবিতে এটা "
                "স্বাভাবিক, তাই এই পরীক্ষা থেকে বেশি কিছু জানা যায়নি।",
            )
        )
    if has_gps:
        findings.append(
            Finding(
                "location_present",
                0,
                "The original file contains location data. Copies shown to staff have it removed.",
                "মূল ফাইলে অবস্থানের তথ্য আছে। কর্মীদের দেখানো কপি থেকে তা সরানো হয়েছে।",
            )
        )
    return {
        "status": "completed",
        "has_metadata": has_metadata,
        "software": software or creator or None,
        "camera_data_present": bool(make or model),
        "capture_time_present": original is not None,
        "location_data_present": has_gps,
        "findings": [f.as_dict() for f in findings],
    }


def _ela_difference(image: Image.Image) -> Image.Image:
    rgb = image.convert("RGB")
    buffer = BytesIO()
    rgb.save(buffer, format="JPEG", quality=ELA_QUALITY)
    buffer.seek(0)
    with Image.open(buffer) as resaved:
        return ImageChops.difference(rgb, resaved.convert("RGB"))


def analyse_error_levels(image: Image.Image) -> dict:
    """Error level analysis over a fixed grid: how unevenly regions react to re-compression."""
    grey = _ela_difference(image).convert("L")
    width, height = grey.size
    cells = []
    for row in range(ELA_GRID):
        for col in range(ELA_GRID):
            box = (
                col * width // ELA_GRID,
                row * height // ELA_GRID,
                max((col + 1) * width // ELA_GRID, col * width // ELA_GRID + 1),
                max((row + 1) * height // ELA_GRID, row * height // ELA_GRID + 1),
            )
            histogram = grey.crop(box).histogram()
            total = sum(histogram) or 1
            cells.append(sum(i * count for i, count in enumerate(histogram)) / total)
    cells.sort()
    typical = median(cells)
    high = cells[int(len(cells) * 0.97) - 1]
    unevenness = round(high / (typical + 0.5), 2)
    reliable = image.format == "JPEG"
    factor = 1.0 if reliable else 0.5
    findings: list[Finding] = []
    # Calibrated on synthetic splices: a pasted region scores about 3.8, genuine photos stay
    # below 1. These are heuristics, not validated thresholds.
    if high >= 2 and unevenness >= 3:
        findings.append(
            Finding(
                "ela_strong",
                round(25 * factor),
                "Some areas react to re-compression very differently from the rest. This can "
                "happen when parts are pasted in or edited; text and sharp edges can also cause it.",
                "ছবির কিছু অংশ বাকি অংশের তুলনায় পুনরায় সংকোচনে অনেক আলাদা আচরণ করে। কোনো অংশ "
                "বসানো বা সম্পাদনা করা হলে এমন হতে পারে; লেখা ও তীক্ষ্ণ কিনারার কারণেও হতে পারে।",
            )
        )
    elif high >= 1.5 and unevenness >= 2:
        findings.append(
            Finding(
                "ela_moderate",
                round(12 * factor),
                "Some areas react to re-compression somewhat differently from the rest. Text, "
                "sharp edges and earlier saves can also cause this.",
                "ছবির কিছু অংশ পুনরায় সংকোচনে বাকি অংশের চেয়ে কিছুটা আলাদা আচরণ করে। লেখা, "
                "তীক্ষ্ণ কিনারা বা আগের সংরক্ষণের কারণেও এমন হতে পারে।",
            )
        )
    return {
        "status": "completed",
        "reliable_for_format": reliable,
        "note_en": (
            "Error level analysis is most useful for JPEG photos."
            if reliable
            else "This is not a JPEG, so error level analysis is less reliable and weighted lower."
        ),
        "unevenness": unevenness,
        "typical_level": round(typical, 2),
        "high_level": round(high, 2),
        "findings": [f.as_dict() for f in findings],
    }


def error_level_map(content: bytes) -> bytes:
    """A brightened difference image: bright regions changed most when re-saved."""
    image = _open(content)
    difference = _ela_difference(image)
    extreme = max(high for _, high in difference.getextrema()) or 1
    brightened = difference.point(lambda value: min(255, value * 255 // extreme))
    brightened.thumbnail((ELA_MAP_MAX_SIDE, ELA_MAP_MAX_SIDE))
    output = BytesIO()
    ImageOps.autocontrast(brightened).save(output, format="PNG")
    return output.getvalue()


def _open(content: bytes) -> Image.Image:
    try:
        image = Image.open(BytesIO(content))
        image.load()
    except (UnidentifiedImageError, OSError) as exc:
        raise ForensicsUnavailable("The image could not be decoded for analysis") from exc
    return image


MODEL_CHECKS = {
    # (weight for strong patterns, weight for some, who checked and what it looks for in en, bn)
    "face_swap": (
        30,
        15,
        "A face-swap (deepfake) detection model",
        "মুখ বদল (ডিপফেক) শনাক্তকারী একটি মডেল",
        "patterns often seen in swapped faces",
        "বদলানো মুখে প্রায়ই দেখা যায় এমন বৈশিষ্ট্য",
    ),
    "ai_generated": (
        30,
        15,
        "An AI-image detection model",
        "এআই-ছবি শনাক্তকারী একটি মডেল",
        "patterns often seen in images made by AI generators",
        "এআই দিয়ে তৈরি ছবিতে প্রায়ই দেখা যায় এমন বৈশিষ্ট্য",
    ),
    # Kept low on purpose: on its own a voice score can reach "some signs" but never "notable".
    # Narrowband phone-line copies of real speech were still flagged 3 to 5 times in 73.
    "voice_clone": (
        30,
        15,
        "A synthetic-voice detection model",
        "কৃত্রিম কণ্ঠ শনাক্তকারী একটি মডেল",
        "patterns often seen in cloned or computer-generated voices",
        "নকল করা বা কম্পিউটারে তৈরি কণ্ঠে প্রায়ই দেখা যায় এমন বৈশিষ্ট্য",
    ),
}
# Score needed for "strong" and "some" patterns, from the December 2026 trial (see
# docs/media-forensics.md). The face-swap model gave real portraits up to 0.73, so it needs a
# higher bar; the AI-image model gave real photos at most 0.02. The voice score is the lower of
# two models, so both must agree.
MODEL_THRESHOLDS = {"face_swap": (0.9, 0.8), "ai_generated": (0.8, 0.6), "voice_clone": (0.9, 0.7)}
MODEL_CAVEAT_EN = (
    " Detection models make mistakes, especially on small, blurry or heavily compressed files."
)
MODEL_CAVEAT_BN = " শনাক্তকারী মডেল ভুল করতে পারে, বিশেষ করে ছোট, ঝাপসা বা বেশি সংকুচিত ফাইলে।"
# A low score must never read as proof that a file is genuine.
LOW_SCORE_CAVEAT = {
    "face_swap": (
        " This does not show the face is real; the model misses some face swaps.",
        " এর মানে এই নয় যে মুখটি আসল; মডেলটি কিছু মুখ বদল ধরতে পারে না।",
    ),
    "ai_generated": (
        " This does not show the image is a real photo; the model misses some AI images.",
        " এর মানে এই নয় যে ছবিটি আসল; মডেলটি কিছু এআই ছবি ধরতে পারে না।",
    ),
    "voice_clone": (
        (
            " This does not show the voice is real; in testing the models missed most newer "
            "English computer voices and some Bangla ones."
        ),
        (
            " এর মানে এই নয় যে কণ্ঠটি আসল; পরীক্ষায় মডেলগুলো বেশিরভাগ নতুন ইংরেজি "
            "কম্পিউটার-কণ্ঠ এবং কিছু বাংলা কণ্ঠ ধরতে পারেনি।"
        ),
    ),
}
MODEL_STATUS_NOTES = {
    "not_available": (MODEL_CHECK_NOTE_EN, MODEL_CHECK_NOTE_BN),
    "no_face": (
        "No clear face was found, so the face-swap check did not run.",
        "স্পষ্ট কোনো মুখ পাওয়া যায়নি, তাই মুখ বদল পরীক্ষা চালানো হয়নি।",
    ),
    "not_photo": (
        (
            "The faces look drawn or computer-made, so the face-swap model, which was trained on "
            "photos, was not used."
        ),
        "মুখগুলো আঁকা বা কম্পিউটারে তৈরি মনে হচ্ছে, তাই ছবির ওপর প্রশিক্ষিত মুখ বদল মডেলটি ব্যবহার করা হয়নি।",
    ),
    "no_speech": (
        "No clear speech was found, so the voice-clone check did not run.",
        "স্পষ্ট কোনো কথা পাওয়া যায়নি, তাই কণ্ঠ নকলের পরীক্ষা চালানো হয়নি।",
    ),
    "unreadable": (
        "The file could not be decoded for this check.",
        "এই পরীক্ষার জন্য ফাইলটি পড়া যায়নি।",
    ),
    "failed": (
        "This check failed to run. Please try again later.",
        "পরীক্ষাটি চালানো যায়নি। পরে আবার চেষ্টা করুন।",
    ),
}


def _model_check(kind: str, result: dict | None) -> dict:
    """Turn a model score into a reason with plain wording. Scores are suggestions only."""
    status = (result or {}).get("status", "not_available")
    if status != "completed":
        note_en, note_bn = MODEL_STATUS_NOTES.get(status, MODEL_STATUS_NOTES["failed"])
        return {"status": status, "note_en": note_en, "note_bn": note_bn, "findings": []}
    score = float(result["score"])
    high, medium, who_en, who_bn, what_en, what_bn = MODEL_CHECKS[kind]
    shown = f"{score:.2f}"
    strong_at, some_at = MODEL_THRESHOLDS[kind]
    if score >= strong_at:
        weight, en, bn = high, f"found strong {what_en}", f"{what_bn} জোরালোভাবে পেয়েছে"
    elif score >= some_at:
        weight, en, bn = medium, f"found some {what_en}", f"কিছু {what_bn} পেয়েছে"
    else:
        weight, en, bn = 0, f"found few {what_en}", f"{what_bn} খুব কম পেয়েছে"
    finding = Finding(
        kind,
        weight,
        f"{who_en} {en} (model score {shown} of 1)."
        + (MODEL_CAVEAT_EN if weight else LOW_SCORE_CAVEAT[kind][0]),
        f"{who_bn} {bn} (মডেল স্কোর ১-এর মধ্যে {shown})।"
        + (MODEL_CAVEAT_BN if weight else LOW_SCORE_CAVEAT[kind][1]),
    )
    return {
        "status": "completed",
        "score": round(score, 3),
        "model": result.get("model"),
        "items_checked": result.get("items_checked"),
        "note_en": finding.en,
        "note_bn": finding.bn,
        "findings": [finding.as_dict()],
    }


def _level(score: int) -> str:
    if score >= 50:
        return "notable_signs"
    if score >= 20:
        return "some_signs"
    return "few_signs"


def combine(findings: list[dict], subject: str = "image", checked: bool = True) -> dict:
    """One risk score from 0 to 100 with every contributing reason. Never a verdict."""
    score = min(100, sum(f["weight"] for f in findings))
    level = _level(score) if checked or score else "not_checked"
    reasons = [f for f in findings if f["weight"] > 0] + [f for f in findings if f["weight"] == 0]
    if level == "not_checked":
        reasons.insert(
            0,
            Finding(
                "not_checked",
                0,
                "The main check for this file could not run, so no score can be given.",
                "এই ফাইলের মূল পরীক্ষাটি চালানো যায়নি, তাই কোনো স্কোর দেওয়া যাচ্ছে না।",
            ).as_dict(),
        )
    elif not any(f["weight"] > 0 for f in findings):
        thing_en, thing_bn = (
            ("image", "ছবিটি") if subject == "image" else ("recording", "রেকর্ডিংটি")
        )
        reasons.insert(
            0,
            Finding(
                "no_signs",
                0,
                f"These checks found no signs of editing. That does not prove the {thing_en} "
                "is unedited.",
                "এই পরীক্ষাগুলোতে সম্পাদনার কোনো লক্ষণ পাওয়া যায়নি। তবে এর মানে এই নয় যে "
                f"{thing_bn} অবশ্যই অসম্পাদিত।",
            ).as_dict(),
        )
    label_en, label_bn = LEVELS[level]
    return {
        "score": score,
        "level": level,
        "label_en": label_en,
        "label_bn": label_bn,
        "reasons": reasons,
    }


def _summaries(risk: dict, sha256: str, subject: str = "image") -> tuple[str, str]:
    lines_en = [f"- {r['en']}" for r in risk["reasons"]]
    lines_bn = [f"- {r['bn']}" for r in risk["reasons"]]
    short = sha256[:16]
    scored = risk["level"] != "not_checked"
    thing_en, thing_bn = ("image", "ছবিটি") if subject == "image" else ("recording", "রেকর্ডিংটি")
    result_en = f"Result: {risk['label_en']}" + (
        f" (score {risk['score']} of 100)." if scored else "."
    )
    result_bn = f"ফল: {risk['label_bn']}" + (
        f" (১০০-এর মধ্যে স্কোর {risk['score']})।" if scored else "।"
    )
    summary_en = "\n".join(
        [
            f"This {thing_en} was checked automatically for signs of editing.",
            result_en,
            "Reasons:",
            *lines_en,
            f"The checks ran on the sealed original file (SHA-256 starts {short}).",
            DISCLAIMER_EN,
        ]
    )
    summary_bn = "\n".join(
        [
            f"এই {thing_bn} সম্পাদনার লক্ষণের জন্য স্বয়ংক্রিয়ভাবে পরীক্ষা করা হয়েছে।",
            result_bn,
            "কারণ:",
            *lines_bn,
            f"পরীক্ষাটি সিল করা মূল ফাইলের ওপর চালানো হয়েছে (SHA-256 শুরু {short})।",
            DISCLAIMER_BN,
        ]
    )
    return summary_en, summary_bn


def not_applicable(media_type: str) -> dict:
    reason = Finding(
        "not_applicable",
        0,
        "Forensic checks apply to JPEG and PNG images and to MP3, WAV, OGG and M4A audio.",
        "ফরেনসিক পরীক্ষা শুধু JPEG ও PNG ছবি এবং MP3, WAV, OGG ও M4A অডিওর জন্য প্রযোজ্য।",
    ).as_dict()
    return {
        "method_version": FORENSICS_VERSION,
        "applicable": False,
        "media_type": media_type,
        "risk": None,
        "reasons": [reason],
        "summary_en": reason["en"],
        "summary_bn": reason["bn"],
        "disclaimer_en": DISCLAIMER_EN,
        "disclaimer_bn": DISCLAIMER_BN,
    }


def analyse_image(
    content: bytes,
    media_type: str,
    sha256: str,
    sealed_at: datetime | None = None,
    model_results: dict | None = None,
) -> dict:
    if media_type not in IMAGE_TYPES:
        return not_applicable(media_type)
    image = _open(content)
    metadata = analyse_metadata(image, content, sealed_at)
    levels = analyse_error_levels(image)
    models = model_results or {}
    face_swap = _model_check("face_swap", models.get("face_swap"))
    ai_generated = _model_check("ai_generated", models.get("ai_generated"))
    findings = metadata["findings"] + levels["findings"]
    for check in (face_swap, ai_generated):
        findings.extend(check.get("findings", []))
    risk = combine(findings)
    summary_en, summary_bn = _summaries(risk, sha256)
    return {
        "method_version": FORENSICS_VERSION,
        "applicable": True,
        "media_type": media_type,
        "risk": {k: risk[k] for k in ("score", "level", "label_en", "label_bn")},
        "reasons": risk["reasons"],
        "checks": {
            "metadata": metadata,
            "error_level": levels,
            "reverse_search": {
                "status": "manual",
                "services": list(REVERSE_SEARCH_SERVICES),
                "steps_en": list(REVERSE_SEARCH_STEPS_EN),
                "steps_bn": list(REVERSE_SEARCH_STEPS_BN),
                "note_en": "Obhijughub never uploads your image to a search site for you.",
                "note_bn": "অভিযোগহাব কখনো আপনার হয়ে কোনো সার্চ সাইটে ছবি আপলোড করে না।",
            },
            "face_swap": face_swap,
            "ai_generated": ai_generated,
        },
        "summary_en": summary_en,
        "summary_bn": summary_bn,
        "disclaimer_en": DISCLAIMER_EN,
        "disclaimer_bn": DISCLAIMER_BN,
    }


def _voice_tool_named(content: bytes) -> str | None:
    head = content[:AUDIO_SCAN_BYTES].lower()
    for tool in VOICE_TOOLS:
        if tool.encode() in head:
            return tool
    return None


def analyse_audio(
    content: bytes, media_type: str, sha256: str, model_results: dict | None = None
) -> dict:
    """Voice-clone warning for audio evidence: file tags plus the optional voice model."""
    if media_type not in AUDIO_TYPES:
        return not_applicable(media_type)
    findings: list[dict] = []
    tool = _voice_tool_named(content)
    if tool:
        findings.append(
            Finding(
                "voice_tool_named",
                35,
                f"The file's details name a voice-generation tool ({tool}).",
                f"ফাইলের তথ্যে একটি কণ্ঠ তৈরির টুলের নাম আছে ({tool})।",
            ).as_dict()
        )
    voice_clone = _model_check("voice_clone", (model_results or {}).get("voice_clone"))
    findings.extend(voice_clone["findings"])
    if voice_clone["status"] != "completed":
        findings.append(
            Finding(
                "voice_clone_unavailable", 0, voice_clone["note_en"], voice_clone["note_bn"]
            ).as_dict()
        )
    risk = combine(findings, "audio", checked=voice_clone["status"] == "completed")
    summary_en, summary_bn = _summaries(risk, sha256, "audio")
    return {
        "method_version": FORENSICS_VERSION,
        "applicable": True,
        "media_type": media_type,
        "risk": {k: risk[k] for k in ("score", "level", "label_en", "label_bn")},
        "reasons": risk["reasons"],
        "checks": {
            "voice_tool": {"named": tool},
            "voice_clone": voice_clone,
            "voice_guidance": {
                "steps_en": list(VOICE_CHECK_STEPS_EN),
                "steps_bn": list(VOICE_CHECK_STEPS_BN),
            },
        },
        "summary_en": summary_en,
        "summary_bn": summary_bn,
        "disclaimer_en": DISCLAIMER_EN,
        "disclaimer_bn": DISCLAIMER_BN,
    }


def analyse(
    content: bytes,
    media_type: str,
    sha256: str,
    sealed_at: datetime | None = None,
    model_results: dict | None = None,
) -> dict:
    if media_type in AUDIO_TYPES:
        return analyse_audio(content, media_type, sha256, model_results)
    return analyse_image(content, media_type, sha256, sealed_at, model_results)
