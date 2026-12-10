# Browser extension

The extension (`apps/extension`) lets a victim capture abuse from the page they are viewing in Chrome or
Edge. It works only after their click, keeps everything on their computer until they approve, and hands
the approved file to the web app (PWA), which seals it with the normal evidence upload.

## Flow

```mermaid
sequenceDiagram
  actor V as Victim
  participant P as Popup
  participant S as Service worker
  participant T as Social media tab
  participant R as Review tab (extension)
  participant W as Web app tab
  participant A as API
  V->>P: click toolbar button (grants activeTab for this tab only)
  P->>S: capture(tabId, optional area)
  alt capture an area
    S->>T: select an area and capture those pixels
  else capture the visible tab
    S->>T: captureVisibleTab + read visible text (scripting)
  end
  S->>R: open review.html#<capture id> (data in storage.session)
  R->>R: detect abuse, OCR fallback, blur, choose context
  V->>R: prepare, check hash, approve, send
  R->>S: approved PNG + SHA-256
  S->>W: open <web app>/#capture=<one-time id>
  W->>S: claim(id) via externally_connectable
  S-->>W: PNG, once, only to that tab and origin, within 10 minutes
  W->>A: GET /support/legal-references (public catalog)
  W->>W: match references to the kept abuse types
  V->>W: complaint ID, passphrase, second approval
  W->>A: POST /evidence/upload (approved=true)
  A-->>W: sealed SHA-256 (same as in the extension)
```

## The evidence file

One PNG holds the blurred screenshot plus an uncompressed UTF-8 text chunk (`iTXt`, keyword
`ObhijogHub-Capture`). The chunk records:
- the page URL, title, capture time and whether an area or the visible tab was captured;
- the messages the victim kept, each with its visible sender label, source (page text, OCR, box or
  typed), whether the victim edited it, and its abuse types with confidence and who set each one;
- the context messages;
- how many areas were blurred;
- the detector and OCR versions.

The picture and the text are hashed together, so the SHA-256 shown before approval is the hash the server
seals. The web app reads the same chunk to show what will be added.

## Requirement coverage

| Requirement | How it is met | Checked by |
| --- | --- | --- |
| FR 1.2: capture the visible tab and page text only on click, using activeTab | No content scripts and no host permissions. The page is read only after the toolbar click or its shortcut. Only text visible on screen is read: no scrolling and no loading of more comments. | `package.test.mjs`; Edge end-to-end test |
| FR 1.2: flagged message plus 3–5 messages of context | `contextFor` takes half before and half after, borrowing from the other side at the edges. The victim picks 3, 4 or 5 and can untick any. | `evidence.test.mjs`; end-to-end test (5 context messages) |
| FR 1.2: page URL and capture time | Stored in the file. Time is shown in Asia/Dhaka. The final review identifies types and matches active Bangladesh legal references. Evidence metadata uses the source page URL. | end-to-end tests check the page URL, types and catalog links |
| FR 1.2: OCR on the device for Bangla and English | Tesseract.js 7 with `ben+eng` (tessdata_fast), bundled. Lines far apart are kept as separate messages. | end-to-end test reads English and Bangla text drawn on a canvas |
| FR 1.2: highlight; victim confirms, removes or adds | Red, yellow dashed and blue boxes on the picture. Messages can be kept, removed, edited, marked from the list, drawn as a box or typed; types can be removed or added. | end-to-end tests |
| FR 1.2: say plainly when nothing is found; never invent a match | Says nothing was found and that this does not mean there is none, then offers the list, box drawing and typing. Nothing is pre-marked unless the detector or the victim marked it. | end-to-end test on a harmless chat |
| FR 1.2: low-confidence results are "possible" and need confirmation | Scores of 0.4–0.7, and OCR text read with under 70% confidence, are marked "Possible — needs your confirmation". They are not included until the victim ticks them. | `detector.test.mjs` |
| FR 1.2: blur tool for bystanders' names and faces | Three layers. (1) **Other people hidden by default**: everyone named on the page who sent none of the kept messages has their name and profile picture pixelated, and their name replaced by `[#1]`, `[#2]`… in the saved text (the victim can turn this off). (2) **Faces found on the device** by Google's BlazeFace model (see *Face finder*), outlined in purple; one button blurs them all, undoable. (3) **Manual blur** with mouse or keyboard; undo, redo and clear. Pixelation uses blocks of at least 16 px and coarse colours. | end-to-end tests: bystander names absent from the web app, profile pictures and a drawn face reduced to flat blocks, keyboard blur |
| FR 1.2: upload only approved evidence | Any change after **Prepare** clears the approval. The web app needs a second approval, and the API rejects `approved=false`. | end-to-end test: one upload, only after both approvals |
| FR 1.3: 16 types, label plus confidence, doxxing, sextortion, suggestions only | See *Detector* below. Every result shows the type, a percentage and the words that caused it. | `detector.test.mjs` |
| FR 1.3: compressed classifier on the device | Word-list detector plus a trained 8-bit logistic-regression model over hashed n-grams (`lib/text-model.js`, 640 KB), both in the review tab, no network. Trained by `tools/train_text_model.py` on two public CC BY 4.0 datasets; see *Trained text model*. | `text-model.test.mjs` (JavaScript matches the Python trainer exactly; the model never makes "likely" on its own); network checks below |
| NFR 2.7: macro-F1 ≥ 0.80 Bangla, ≥ 0.70 Banglish; recall ≥ 0.85 for threats; version and confidence stored; per-group results | **Partly met** (held-out test set, model alone): macro-F1 **0.735 Bangla** (target 0.80, not met), **0.703 Banglish** (met), threat recall **0.88** (met). Through the whole detector, which is stricter to avoid false alarms: 0.681 / 0.672, threat recall 0.85 / 0.81. Model version and each confidence are stored in the evidence file. Results by language and by the target's gender are below. Sextortion and intimate-image cases have no labelled data, so their recall is not measured. | `model.json`; `tools/eval_detector.mjs` |
| NFR 2.1: activeTab, scripting, storage only; no background host access | Manifest checked by a test. | `package.test.mjs` |
| NFR 2.2: OCR on the device; no unapproved content leaves it; network test | CSP `connect-src 'self'` on extension pages and workers. The web app requests the public legal catalog without incident data and uploads evidence only after both approvals. | end-to-end test "browser network log…" |
| NFR 2.3: results within 5 s | Measured from capture to results on screen (AMD Ryzen 7 7435HS laptop, 16 GB): page text 0.2–0.4 s; OCR fallback on a full 1280×900 screenshot 0.9–1.6 s. The face search starts after the results are shown and runs in a background worker (about 2.3 s), so it never delays them. | end-to-end annotations |
| NFR 2.6: Bangla default, English; labels; keyboard; contrast ≥ 4.5:1 | Text lives in `i18n/*.json`. Every control has a label. The picture tools work by keyboard (arrows, Enter, Esc, Ctrl+Z/Y). Text colours measure 6.3:1 to 13.3:1; focus ring 4.3:1. Dates use Bangla digits in Bangla. | `package.test.mjs`; contrast calculation |
| NFR 2.8: Chrome and Edge 120+, MV3; OCR fallback; deploys separately | `minimum_chrome_version` 120. OCR starts for a selected area and when no page text can be read. Load the folder as an unpacked extension. | end-to-end tests on Chrome and Edge |
| NFR 2.9: no scraping, no background reading, no unmasking | The extension reads just the active incident tab after a click. Area capture starts with the selected pixels. | code review and browser tests |

## Hand-off security

- The transfer ID is 32 random bytes, sent in the URL fragment, which is never sent to a server. The web
  app removes it from the address bar at once.
- A transfer can be claimed once, within 10 minutes, and only by the tab the extension opened, from the
  origin the victim chose. Allowed origins are the production web app or `http://localhost:<port>` /
  `http://127.0.0.1:<port>`.
- The web app checks the SHA-256 of what it received before showing it, and it talks only to extension
  IDs in `VITE_EXTENSION_IDS`.
- Captures sit in `chrome.storage.session`, which is memory only and readable only by the extension's own
  pages. A capture is deleted when its review tab closes; everything goes when the browser closes.
- The page reader runs in the extension's isolated world and returns plain data. All page text is
  inserted with `textContent`.

## Face finder

`lib/face.js` runs Google MediaPipe's BlazeFace short-range detector (Apache-2.0, 101,000 weights,
404 KB) with a small JavaScript engine written for its 8 operations, so no WebAssembly runtime is added.
`tests/face.test.mjs` checks the engine's output matches ONNX Runtime on the original model. A screenshot
is read in overlapping tiles (256, 512 and whole-screen, on a copy at most 900 px high), about 55 runs
of 37 ms each, in a background worker. Found faces are only suggestions: they are outlined, and the
victim chooses to blur them. Source, licence and hashes: `data/face/NOTICE.md`.

## Detector

`lib/detector.js` scores text with hand-written Bangla, Banglish and English patterns from
`data/lexicon.json` (121 rules), with these extra checks:
- **Doxxing**: Bangladeshi mobile numbers (with or without +880, in Bangla or English digits); NID-length
  numbers (10, 13 or 17 digits); email addresses; and addresses (a house or road number, or two place
  names).
- **Sextortion**: a money demand and an exposure threat in the same conversation, even in two messages.
  Separate messages from different or unknown senders are marked "possible" and need confirmation.
- **Extortion**: a money demand with a threat but no exposure.
- **Child grooming**: an age question together with secrecy or a sexual request.

Everyday Bangla phrases that share words with threats are tested so they are not flagged. Examples:
"কাজ শেষ করে", "তোমার শরীর কেমন", "মশা মারব", "রেট কত", "হাত নেড়ে".

## Trained text model

`tools/train_text_model.py` trains one logistic regression per type for abusive comments, sexual
harassment, hate speech and threats, plus an "any abuse" head. It uses hashed word 1–2-grams and
character 2–4-grams (131,072 buckets) and stores the weights as 8-bit integers (640 KB, version
`bn-banglish-2026.12-1`). Training data (CC BY 4.0, Mendeley Data; only the weights are in this
repository, see `data/text-model/NOTICE.md`):
- *Bangla Multilabel Cyberbully, Sexual Harassment, Threat and Spam Detection Dataset*,
  doi:10.17632/sz5558wrd4 (12,546 Bangla comments; the target's gender is recorded).
- *Code-mixed Chaos: Multi-labeled Banglish & Bangla Corpus for Toxicity analysis*,
  doi:10.17632/23dp3t88vk (10,234 comments, each in Banglish and in Bangla).

Labels are mapped to our types (bully, vulgar, troll, insult → abusive comments; sexual → sexual
harassment; religious, loathe, race → hate speech; threat → threats; spam-only rows left out). After
removing duplicates there are 29,793 rows, split 70/15/15 (20,870 / 4,441 / 4,482) with each Bangla
comment and its Banglish twin in the same part. Settings and thresholds were chosen on the validation
part only; the test part was measured once. Training takes about a minute on a laptop and gives the
same weights every time (fixed seed).

**Results on the held-out test part** (F1 / recall; the model alone, at the "possible" thresholds):

| Test rows | Macro-F1 (4 types) | Any abuse | Abusive | Sexual harassment | Hate speech | Threats |
| --- | --- | --- | --- | --- | --- | --- |
| All (4,482) | 0.726 | 0.914 / 0.918 | 0.820 / 0.878 | 0.693 / 0.723 | 0.727 / 0.710 | 0.664 / 0.882 |
| Bangla (2,942) | **0.735** | 0.911 / 0.917 | 0.836 / 0.901 | 0.691 / 0.730 | 0.724 / 0.688 | 0.689 / 0.884 |
| Banglish (1,540) | **0.703** | 0.921 / 0.921 | 0.770 / 0.808 | 0.696 / 0.709 | 0.731 / 0.744 | 0.614 / 0.877 |
| Target: women (989) | 0.802 | 0.916 / 0.910 | 0.893 / 0.927 | 0.721 / 0.774 | 0.842 / 0.794 | 0.754 / 0.917 |
| Target: men (421) | 0.691 | 0.867 / 0.886 | 0.852 / 0.928 | 0.500 / 0.568 | 0.732 / 0.703 | 0.679 / 0.884 |

The gap by gender comes mostly from sexual harassment aimed at men, which has few examples. Religion is
not recorded per comment in either dataset, so results by religion cannot be reported.

**How the extension uses it.** Both datasets are mostly abusive (about 58% of rows) and contain no
everyday chat, so on ordinary messages the model raises false alarms. On 34 fictional everyday
messages, the model alone flagged 21; the word lists flagged none but find only 17% of the
datasets' abuse (macro-F1 0.09). The detector therefore combines them (`lib/detector.js`), with
settings chosen on the validation part by `tools/eval_detector.mjs`:
- On a message the word lists flagged, the model adds the types it finds.
- On its own, the model suggests a type only when it is at least 90% sure the message is abusive (70%
  for threats, so they are rarely missed), and never more than "possible", which the victim must
  confirm.
- In a conversation, the model's own suggestions are kept only for senders the word lists or a pattern
  already flagged, so bystanders ("someone report him") are not flagged on the model's word alone.
  Messages with no known sender (OCR) keep them.

Measured on single messages from the test part, the whole detector reaches macro-F1 0.681 (Bangla) and
0.672 (Banglish), any-abuse F1 0.826, threat recall 0.85 (Bangla) and 0.81 (Banglish), and flags 6 of the
34 everyday messages (before the conversation rule).

To retrain (the files must be downloaded by hand, because Mendeley serves them only through a browser
check):

```powershell
python -I apps/extension/tools/train_text_model.py --cyberbully "<folder>\Multilablel Cyberbully Data.csv" --chaos-bangla "<folder>\Bangla.xlsx" --chaos-banglish "<folder>\Banglish.xlsx" --out apps/extension/data/text-model
```

Add `--dump <file outside the repository>` and run `node apps/extension/tools/eval_detector.mjs <file> val`
to compare detector settings (then `test` once). If `data/text-model/` is missing, the extension runs
the word lists only and says so on screen.

## Known limits (be honest about these in the report)

- **Text model quality (NFR 2.7):** Bangla macro-F1 is 0.735, below the 0.80 target; Banglish (0.703)
  and threat recall (0.88) meet theirs. The numbers come from public social-media comments, not from
  victims' chats, so real-world accuracy will be different and probably lower; the model also cannot
  read sarcasm or context. It still raises false alarms on everyday messages that only the conversation
  rule and the victim's confirmation catch. Sextortion, intimate-image abuse and the 11 other types have
  no labelled Bangla data, so they rely on the word lists and patterns, and their recall is unmeasured.
  Reaching 0.80 would need more and closer data (for example real, consented, anonymised reports from
  the platform) or a larger model.
- **Five of the 16 types** (extortion, defamation, body shaming, urging self-harm, child grooming) are not
  named in the requirements. They are now seeded on the server and used by the extension; the team should
  still confirm them with the product owner.
- **Face finding** uses the short-range model, made for faces that fill a good part of the picture. Faces
  smaller than about 40 px (on a 900 px-high screenshot), side views and covered faces can be missed, so
  the screen tells the victim to check and blur any others by hand. Profile pictures are covered by the
  "hide other people" option instead.
- **Hiding other people** relies on the sender names the page reader finds. A name written only inside
  a message, or a sender the page does not mark up, is not hidden automatically.
- OCR uses the fast Tesseract models. Small or stylised text and emoji-heavy screenshots are read less
  well, and a lone "I" is often read as "|" (the detector allows for that). OCR results under 70%
  confidence are never "likely".
- Page-text reading uses common message markup (`article`, list items, comment and message classes). On
  unusual layouts it falls back to text blocks, and to OCR when nothing can be read.
- Automated tests run on Google Chrome 158 and Edge 158. Chrome 137+ ignores `--load-extension`, so the
  Chrome run loads the extension through the browser's debugging protocol (`Extensions.loadUnpacked`,
  with `--enable-unsafe-extension-debugging`); this is a test-only switch.
- Speed was measured on one laptop (Ryzen 7 7435HS). Slower machines will take longer, mainly for OCR.
- Very large screens (for example 4K pages full of photos) can exceed the 10 MB session storage. The
  capture then falls back to a JPEG screenshot. If the approved file is still too large to hand over, the
  victim is told to save a copy and upload it by hand.
- Publishing to the Chrome Web Store gives a different extension ID. Remove `key` from the manifest when
  uploading, then add the store ID to `VITE_EXTENSION_IDS`.
