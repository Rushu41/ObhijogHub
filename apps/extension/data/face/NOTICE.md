# Face finder model

`blazeface.json` and `blazeface.bin` hold the BlazeFace short-range face detector from Google
MediaPipe, licensed under the Apache License 2.0 (see `LICENSE-Apache-2.0`).

- Source file: `models/blaze_face_short_range.onnx` from the Hugging Face repository
  `unity/inference-engine-blaze-face` (Unity's ONNX conversion of the MediaPipe model), 418,465 bytes,
  SHA-256 `587fa34c93de9a523e691669d2405671d67faad86e595e9a63c6d3db401f18f4`.
- Changes: the graph and float32 weights were re-encoded as JSON plus a raw binary by
  `tools/export_blazeface.py`, so the extension can run them with `lib/face.js`. The weights are
  unchanged; `tests/face.test.mjs` checks the output matches ONNX Runtime.
- Paper: V. Bazarevsky et al., "BlazeFace: Sub-millisecond Neural Face Detection on Mobile GPUs",
  arXiv:1907.05047 (2019).
