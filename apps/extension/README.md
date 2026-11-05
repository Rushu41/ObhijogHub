# Local browser extension prototype

Load this directory as an unpacked extension in Chrome or Edge. The only permissions are `activeTab`, `scripting`, and `storage`; no host permissions or background script exist. Clicking **Capture** captures the visible tab and a small region of selected DOM text plus up to two nearby elements on either side. Confirm or edit the text, draw opaque redaction boxes over the screenshot, then explicitly approve a local download. Nothing is uploaded by the extension.

The browser's experimental on-device `TextDetector` is used if available. Most browsers do not expose it; manual text selection/editing is the fallback. Full Bangla/English OCR, robust message identification across social sites, undoable redaction, and direct approved transfer to the PWA are not yet implemented. Do not use the exported file as courtroom-grade evidence; upload through the PWA for sealing.
