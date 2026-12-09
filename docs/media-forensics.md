# Image and audio forensics

Victims, reviewers and assigned pilot officers can check a sealed JPEG, PNG or audio file for
**signs of manipulation**. Every result is a score from 0 to 100 with the reasons behind it and a
plain Bangla and English summary. It is never a verdict that a file is real or fake, and every
summary says so. A qualified examiner should look at anything that matters.

## What runs

| Requirement | Check | Where | Needs a model |
| --- | --- | --- | --- |
| EXIF analysis | Editing-app names, re-save dates, missing camera data, location present (never shown) | API | No |
| Error level analysis | Uneven re-compression across a 24×24 grid, plus a viewable map | API | No |
| Reverse image search | Guidance and links; the victim uploads a location-free copy themselves | API + web | No |
| Face-swap deepfake | Image classifier run on each detected face (OpenCV) that looks like a photo | ML service | Yes |
| AI-generated image | Image classifier on the whole image | ML service | Yes |
| Voice-clone warning | Voice-tool names in file tags, steps to check the voice yourself, and two audio classifiers that must agree, over the speech in the first 60 s | API + ML service | The classifiers do |
| Risk score with reasons | Weighted sum of the findings above | API | No |
| Plain Bangla summary | Generated from the same reasons | API | No |

The checks always run on the sealed original after its SHA-256 is verified. Each run, each
error-level map view and each location-free copy download is written to the audit log. Results
are not stored; they are recalculated on request and added to the report pack PDF.

## Optional models

The model checks report "not available" until the ML service is given local model folders. To
install them (about 1.2 GB of weights plus PyTorch, CPU only):

```
cd apps/ml-service
pip install -e ".[models]"
python scripts/download_forensic_models.py
```

Set the printed settings for the ML service, and set `ML_SERVICE_URL` (and `ML_INTERNAL_TOKEN`
outside development) for the API. A path setting can list several model folders separated by
`;` on Windows or `:` elsewhere. The lowest score is used, so a sign is reported only when every
model agrees, and each model's own score is returned.

| Check | Model (pinned revision) | Licence | Labels |
| --- | --- | --- | --- |
| Face swap | `prithivMLmods/Deep-Fake-Detector-v2-Model` | Apache-2.0 | Realism / Deepfake |
| AI-generated image | `buildborderless/CommunityForensics-DeepfakeDet-ViT` | MIT | One output, `LABEL_0` = AI-made |
| Voice clone (both must agree) | `mo-thecreator/Deepfake-audio-detection` | Apache-2.0 | fake / real |
| | `abhishtagatya/wav2vec2-base-960h-itw-deepfake` | Apache-2.0 | bona-fide / spoof |

The AI-image model needs `transformers` 5.4 or later and `AI_IMAGE_SUSPECT_LABEL=LABEL_0`.

Before changing any model, run it on labelled public-domain or self-made samples:

```
python scripts/evaluate_forensic_models.py voice_clone "models/voice_mo;models/voice_itw" path/to/samples --some 0.7
```

Name the samples `real-*` and `fake-*` or `ai-*`. Use a model only if real files stay below its
"some signs" threshold and most fake files are above it.

Safeguards:
- Weights load only from local folders, only in safetensors format, with Hugging Face offline
  mode on and `trust_remote_code` off. Folders with only pickled weights are refused.
- Evidence goes only to the team's own ML service, never to a hosted inference API.
- Another model can be used if it is a Hugging Face image or audio classifier. Labels such as
  fake, deepfake, artificial or spoof are read as suspect, and real, human or bonafide as
  genuine. For other labels, set `FACE_SWAP_SUSPECT_LABEL`, `AI_IMAGE_SUSPECT_LABEL` or
  `VOICE_CLONE_SUSPECT_LABEL` to the exact label that means fake.

## Local trial (December 2026)

Thirteen open models were run on a laptop CPU through the same code the service uses (face
crops, the photo check, speech windows and the speech check). Test files, none from real cases:

- Real photos: two public-domain NASA astronaut portraits, each as the original, a
  social-media-sized copy and a crop (6 files).
- AI images: three public-domain StyleGAN faces from Wikimedia Commons and small copies (6).
- Face swaps: every pair of the five faces blended locally, including real-onto-real, plus
  small copies (40). A drawn cartoon face.
- Real speech: 73 LibriSpeech audiobook clips (CC BY 4.0, English) and 150 Bangla clips from
  the Google FLEURS `bn_in` dev set (CC BY 4.0; all its speakers are male).
- Computer voices: 30 neural clips (15 English, 15 Bangla, made locally with Meta's MMS models)
  and 20 classic Windows text-to-speech clips.
- Every recording three ways: as made, as a WhatsApp-style Opus voice note, and as a narrowband
  8 kHz phone-line copy. White noise and silence.

Chosen setup:

| Check | "Some signs" at | Real files flagged | Fakes flagged |
| --- | --- | --- | --- |
| AI-generated image | 0.6 | 0 of 6 (highest 0.02) | 6 of 6 AI faces; 30 of 46 incl. swaps |
| Face swap | 0.8 | 0 of 6 (highest 0.73) | 9 of 42; **0 of 4 real-onto-real swaps** |
| Voice clone, both models agree | 0.7 | 3 of 669 (English 3 of 219, all narrowband phone copies; Bangla 0 of 450) | 81 of 150 |

Voice results by kind, both models agreeing: Windows voices were caught 59 of 60 times, Bangla
neural voices 20 of 45, English neural voices 2 of 45. No clean or Opus copy of real speech was
flagged. On real Bangla speech the two models together never scored above 0.005, but the mo
model alone flagged 12 to 18 of 150 clips in each version, which is why both must agree.

Rejected:

| Model | Why |
| --- | --- |
| `haywoodsloan/ai-image-detector-deploy` (previous AI-image model) | Caught 2 of 6 AI faces |
| `Ateeqq/ai-vs-human-image-detector` | Flagged 4 of 6 real photos |
| `prithivMLmods/AI-vs-Deepfake-vs-Real-Siglip2` | Flagged 6 of 6 real photos |
| `MelodyMachine/Deepfake-audio-detection-V2` (previous voice model) | Flagged nothing, not even Windows voices |
| `garystafford/wav2vec2-deepfake-voice-detector` | Flagged all real speech |
| `MattyB95/AST-ASVspoof5-Synthetic-Voice-Detection` | Flagged 72 of 73 clean real clips |
| `MattyB95/AST-ASVspoof2019-Synthetic-Voice-Detection` | Flagged most real clips |
| `mo-thecreator/...` or `abhishtagatya/...` alone | Each flagged 2 to 10 of 73 real clips |

What the trial changed:
- **AI-generated image:** CommunityForensics replaced the previous model.
- **Face swap:** "some signs" needs 0.8 and "strong" 0.9 (`MODEL_THRESHOLDS`), because real
  portraits scored up to 0.73. No model tested, and not error-level analysis either, told
  real-onto-real swaps apart from real photos. Treat this check as weak.
- **Voice clone:** two models must agree, "some signs" needs 0.7, and the voice score is worth
  at most 30 points, so on its own it reaches "some signs" but never "notable signs".
- **Drawn faces:** faces that are mostly flat colour (`looks_like_photo`) are skipped. A cartoon
  scored 0.63 before.
- **Noise and silence:** windows without speech (`has_speech`) are not scored.
- **Low scores:** every low model score says it does not show the file is genuine, and audio
  reports include steps to check a voice yourself.

These figures come from a small set made from a few sources. They show gross failures; they do
not measure accuracy on real complaints. The real Bangla speech was read aloud by male speakers;
women's voices, dialects and casual or emotional speech in real voice notes were not tested.

OpenCV is pinned below version 5 because OpenCV 5 removed the Haar face detector. Without it,
the face-swap model checks the whole image instead.

## Limits

- **No local validation:** the score weights and error-level thresholds are heuristics. They were
  tuned on synthetic test images, not validated on real cases.
- **Model accuracy:** these community models were trained on public datasets.
  The voice models missed most English neural voices; the face-swap model missed real-onto-real
  swaps. Their accuracy
  drops on compressed social-media copies, screenshots, small faces and non-English speech, and
  none was evaluated on Bangladeshi data. A low score does not mean a file is genuine.
- **Video:** video files are not analysed.
- **Audio formats:** M4A audio can be stored, but the voice model decodes only WAV, FLAC, OGG and
  MP3 (it needs `soundfile`). For M4A, the voice-clone check reports that it could not read the file.
