# Bundled OCR engine

Everything in this folder is third-party code and data, bundled so OCR runs on the user's device
without downloading anything. Extensions cannot load code from the internet, and the extension's
content security policy (`connect-src 'self'`) blocks network requests from its pages and workers.

| File | Source | Version | Licence |
| --- | --- | --- | --- |
| `tesseract.min.js`, `worker.min.js` | npm `tesseract.js` (`dist/`) | 7.0.0 | Apache-2.0 (`LICENSE-tesseract.js.md`) |
| `core/tesseract-core-relaxedsimd-lstm.wasm.js`, `core/tesseract-core-simd-lstm.wasm.js` | npm `tesseract.js-core` | 7.0.0 | Apache-2.0 (`LICENSE-tesseract.js-core`) |
| `lang/ben.traineddata`, `lang/eng.traineddata` | github.com/tesseract-ocr/tessdata_fast (`main`) | fetched 2026-12-10 | Apache-2.0 |

`SHA256SUMS` records the hash of every file; `tests/manifest.test.mjs` checks them. The engine picks
the relaxed-SIMD build on Chrome and Edge 120+ and falls back to the SIMD build. The build without
SIMD was left out because every supported browser has SIMD.

To update: download the new packages with `npm pack` (no install scripts run), copy the same files,
then regenerate `SHA256SUMS` with `sha256sum` from this folder.
