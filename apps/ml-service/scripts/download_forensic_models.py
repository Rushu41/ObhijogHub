"""Download the optional forensic models into local folders, once, before the service starts.

Only config files and safetensors weights are fetched, at pinned revisions, so no pickled
code is downloaded. The ML service later loads these folders offline; evidence is never sent
to Hugging Face or any other third party.

Usage (from apps/ml-service, with the `models` extra installed):
    python scripts/download_forensic_models.py [target-folder]
Then set the printed settings for the ML service. The models were chosen in a December 2026
trial (see docs/media-forensics.md); test any replacement with
scripts/evaluate_forensic_models.py first.
"""

import os
import sys
from pathlib import Path

MODELS = {
    # Labels: Realism / Deepfake. ViT, about 330 MB. Weak: see the trial results.
    "face_swap": (
        "prithivMLmods/Deep-Fake-Detector-v2-Model",
        "3a99ae26f52c7ac7c3a53103b6cf3a8b617f7093",
        "Apache-2.0",
    ),
    # One sigmoid output named LABEL_0 meaning AI-made. ViT-Small, about 87 MB. Needs
    # transformers 5.4 or later for its preprocessing.
    "ai_image": (
        "buildborderless/CommunityForensics-DeepfakeDet-ViT",
        "ac6ee457bea904a373065754107451793b56db00",
        "MIT",
    ),
    # The two voice models are used together: a sign needs both to agree.
    # Labels: fake / real. wav2vec2, about 380 MB.
    "voice_mo": (
        "mo-thecreator/Deepfake-audio-detection",
        "e4d9874b493362149cec96ced85f00b00b1a04c0",
        "Apache-2.0",
    ),
    # Labels: bona-fide / spoof, trained on In-the-Wild recordings. wav2vec2, about 380 MB.
    "voice_itw": (
        "abhishtagatya/wav2vec2-base-960h-itw-deepfake",
        "cb2350dec8246c67a5924462659c1796214f019f",
        "Apache-2.0",
    ),
}
FILES = ["config.json", "preprocessor_config.json", "model.safetensors"]


def main(target: Path) -> None:
    from huggingface_hub import snapshot_download

    folders = {}
    for name, (repo, revision, licence) in MODELS.items():
        folder = (target / name).resolve()
        snapshot_download(
            repo, revision=revision, local_dir=folder, allow_patterns=FILES
        )
        print(f"downloaded {repo} ({licence}) to {folder}")
        folders[name] = str(folder)
    print()
    print(f"FACE_SWAP_MODEL_PATH={folders['face_swap']}")
    print(f"AI_IMAGE_MODEL_PATH={folders['ai_image']}")
    print("AI_IMAGE_SUSPECT_LABEL=LABEL_0")
    print(
        f"VOICE_CLONE_MODEL_PATH={os.pathsep.join([folders['voice_mo'], folders['voice_itw']])}"
    )


if __name__ == "__main__":
    default = Path(__file__).resolve().parents[1] / "models"
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else default)
