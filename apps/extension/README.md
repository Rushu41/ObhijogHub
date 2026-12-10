# ObhijogHub Capture (Chrome and Edge extension)

The extension captures evidence from the page the victim is looking at, **only when they click it**.
Everything happens on their computer until they approve. Design, requirement coverage and
limitations are in [docs/browser-extension.md](../../docs/browser-extension.md).

## Install for testing

1. Open `chrome://extensions` (Chrome) or `edge://extensions` (Edge), version 120 or newer.
2. Turn on **Developer mode** and choose **Load unpacked**, then pick this `apps/extension` folder.
3. The extension ID is always `immjbfaeopgenoeipakjccnnjngaolnp`, because `manifest.json` carries a fixed
   public key. The web app only talks to the IDs in `VITE_EXTENSION_IDS` (that ID by default).

No build step and no `npm install` are needed. `package.json` exists only so Node can run the unit tests.

## Use

1. On the page with the abuse, optionally select the abusive message.
2. Click the toolbar button (or press **Alt+Shift+O**). Choose **Capture an area** to select
   messages directly on the page, or **Capture visible tab** for the full visible page.
   With a keyboard, move with the arrow keys and use **Enter** to set each corner. **Esc** cancels.
   An area capture uses local OCR on the selected image.
3. A review tab opens. It shows what was found and lets the victim:
   - confirm, correct, remove or add messages and abuse types;
   - choose 3–5 messages of context around each one;
   - hide other people: their names and profile pictures are blurred, and their names replaced by `[#1]`,
     `[#2]`… in the text (on by default);
   - blur the faces the extension found, or any area by hand (with undo and redo);
   - mark a message by drawing a box, which is then read with OCR.
4. **Prepare the evidence** builds one PNG file: the blurred screenshot with the chosen text and page
   details stored inside it. The screen shows its SHA-256 hash.
5. After ticking the approval box, the victim can **open ObhijogHub to add it to the case**.
   The web review shows the kept messages, their suggested types and matching Bangladesh legal
   references. Enter the complaint ID and passphrase and confirm to seal the file. The server's
   hash matches the one shown in step 4. They can also **save a copy** and upload it by hand.

Unpacked installs select **Local test site** with `http://localhost:5173` prefilled.
You can enter a different local origin or choose **ObhijogHub website** for the hosted app.
After seeding categories, run `python scripts/seed_demo_legal_rules.py` from the project root to
load example references into a local development database.

## Files

| Path | Purpose |
| --- | --- |
| `manifest.json` | Manifest V3; permissions `activeTab`, `scripting`, `storage` only. |
| `background.js` | Service worker: capture after a click, and the one-time hand-off to the web app. |
| `popup.*` | The small window behind the toolbar button. |
| `review.*` | The review, blur, approval and send screen. |
| `lib/page-reader.js` | Reads the text that is visible on screen (injected only after the click). |
| `lib/select-region.js` | Lets the user select an area in the incident tab before capture. |
| `lib/detector.js`, `data/lexicon.json`, `data/labels.json` | On-device abuse suggestions for 16 types (word lists and patterns). |
| `lib/text-model.js`, `data/text-model/` | Compressed trained classifier (640 KB, 8-bit), a second opinion next to the word lists; trained by `tools/train_text_model.py`, measured by `tools/eval_detector.mjs`. Results and limits are in `docs/browser-extension.md`. |
| `lib/face.js`, `lib/face-worker.js`, `data/face/` | Face finder for the blur tool (BlazeFace, Apache-2.0; see `data/face/NOTICE.md`). |
| `tools/` | Scripts that export the face model, train the text model and measure the detector (not loaded by the extension). |
| `lib/ocr.js`, `vendor/tesseract/` | Bangla and English OCR on the device (Tesseract.js, see `vendor/tesseract/NOTICE.md`). |
| `lib/evidence.js` | Context choice, PNG text chunk, hashing, hand-off checks. |
| `i18n/bn.json`, `i18n/en.json`, `_locales/` | All interface text, Bangla by default. |

## Tests

```powershell
cd apps/extension; node --test tests/*.test.mjs
```

The tests cover the detector, the evidence format, permissions and security policy, bundled file hashes,
translations, the face engine (against ONNX Runtime) and the text model (against the Python trainer). The end-to-end browser tests are in `apps/web/e2e/extension.spec.ts`. They load this
extension into real Edge and run with the other web tests:

```powershell
cd apps/web; $env:E2E_BROWSER_CHANNEL='msedge'; npx playwright test e2e/extension.spec.ts
```

Use `chrome` instead of `msedge` to run them in Google Chrome. Chrome 137+ ignores `--load-extension`, so
the test loads the extension through Chrome's debugging protocol instead.
