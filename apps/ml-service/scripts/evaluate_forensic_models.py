"""Check a forensic model on labelled sample files before turning it on.

Usage (from apps/ml-service, with the `models` extra installed):
    python scripts/evaluate_forensic_models.py KIND MODEL_FOLDER[;MODEL_FOLDER] SAMPLES_FOLDER
        [--some 0.6] [--label LABEL]

Several model folders are joined with the path separator (";" on Windows, ":" elsewhere) and
must all agree, as in the service.

KIND is face_swap, ai_generated or voice_clone. Name the samples real-*.jpg / real-*.wav for
genuine files and fake-*.* or ai-*.* for manipulated or generated ones. Use public-domain or
self-made files only, never evidence from real cases. The files go through the same steps as
in the service (face crops and the photo check, speech windows and the speech check).

A model is worth enabling only if real files stay below the "some signs" threshold the API uses
(MODEL_THRESHOLDS in apps/api/app/services/forensics.py) and most fake files are above it.
"""

import argparse
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

IMAGE_SUFFIXES = {".jpg", ".jpeg", ".png"}
AUDIO_SUFFIXES = {".wav", ".mp3", ".ogg", ".flac", ".m4a"}
LABEL_SETTINGS = {
    "face_swap": "FACE_SWAP_SUSPECT_LABEL",
    "ai_generated": "AI_IMAGE_SUSPECT_LABEL",
    "voice_clone": "VOICE_CLONE_SUSPECT_LABEL",
}
SETTINGS = {
    "face_swap": "FACE_SWAP_MODEL_PATH",
    "ai_generated": "AI_IMAGE_MODEL_PATH",
    "voice_clone": "VOICE_CLONE_MODEL_PATH",
}


def label(path: Path) -> str | None:
    name = path.name.lower()
    if name.startswith("real-"):
        return "real"
    if name.startswith(("fake-", "ai-")):
        return "fake"
    return None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("kind", choices=sorted(SETTINGS))
    parser.add_argument("model", help="model folder(s)")
    parser.add_argument(
        "--label", default="", help="exact label meaning fake, if not standard"
    )
    parser.add_argument("samples", type=Path)
    parser.add_argument(
        "--some", type=float, default=0.6, help="API 'some signs' threshold"
    )
    args = parser.parse_args()
    folders = [
        str(Path(part).resolve()) for part in args.model.split(os.pathsep) if part
    ]
    os.environ[SETTINGS[args.kind]] = os.pathsep.join(folders)
    os.environ[LABEL_SETTINGS[args.kind]] = args.label

    from app import media

    suffixes = AUDIO_SUFFIXES if args.kind == "voice_clone" else IMAGE_SUFFIXES
    results = {"real": [], "fake": []}
    for path in sorted(args.samples.iterdir()):
        truth = label(path)
        if truth is None or path.suffix.lower() not in suffixes:
            continue
        content = path.read_bytes()
        if args.kind == "voice_clone":
            check = media.analyse_audio(content)["voice_clone"]
        else:
            check = media.analyse_image(content)[args.kind]
        score = check.get("score")
        print(
            f"{truth:4}  {path.name:44}  {check['status']:13}  {score if score is not None else '-'}"
        )
        if score is not None:
            results[truth].append(score)

    real, fake = results["real"], results["fake"]
    print()
    if real:
        flagged = sum(score >= args.some for score in real)
        print(
            f"real files flagged at >= {args.some}: {flagged} of {len(real)} (max {max(real):.2f})"
        )
    if fake:
        caught = sum(score >= args.some for score in fake)
        print(
            f"fake files flagged at >= {args.some}: {caught} of {len(fake)} (min {min(fake):.2f})"
        )
    if not real or not fake:
        print("Add both real-* and fake-*/ai-* samples for a fair test.")


if __name__ == "__main__":
    main()
