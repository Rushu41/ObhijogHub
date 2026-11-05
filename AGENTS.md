# Obhijughub repository notes

- Treat the OvijogHub requirements as the product scope; the Nirapod overview is an engineering reference when it agrees.
- NID collection is limited to authenticated citizen onboarding: encrypt the document and number, store only a keyed fingerprint for uniqueness, require citizen confirmation of OCR, and never expose NID data in queues, notifications, analytics, or public responses. Never add anonymous IP persistence, public evidence URLs, guilt claims, or automatic police/platform submission.
- Anonymous tracking always needs complaint ID and passphrase. Staff routes require server-side role checks and MFA.
- Keep identity and evidence encrypted with distinct keys. Keep original evidence immutable and verify hashes on access.
- AI output is a suggestion until human review. Police work is disabled unless a configured partner workflow exists.
- Add tests for sensitive flows; document unimplemented or simulated features accurately.
