# Delivery status (6 November 2026)

The repository is a **local student prototype**. It implements a report, review, evidence, consent and optional partner-pilot path, but it has not passed the source prompt's five production gates.

| Area | Implemented locally | Remaining before the source acceptance gate |
|---|---|---|
| Foundation | FastAPI, React, clean PostgreSQL 17 migration, anonymous six-word access, identity encryption, staff TOTP and roles, Bangla-first UI | End-to-end browser run, real OTP for shared use |
| Evidence | Approved upload, encrypted immutable original, SHA-256 verification, local timestamp certificate, metadata-stripped image copy, audited staff reveal, click-only MV3 capture/redaction UI | Trusted RFC 3161 provider, malware scan, witness contribution, robust Bangla/English on-device OCR, video sanitisation, verified extension-to-PWA transfer |
| AI and safety | Independent development heuristic service, versioned suggestions pending human review, configurable severity, victim severity escalation and 11 seeded categories | Image forensics (EXIF/ELA), evaluated model and held-out metrics |
| Case workflow | Severity queue, decisions, internal notes, two-way messages, 30-day victim reopen, draft approval, English PDF pack, consent-gated disclosure, feature-flagged police pilot | Duplicate linking, response clocks, full Bangla PDF font/layout, configured partner routing directory |
| Administration and release | Staff/unit/configuration APIs, in-app notices, aggregate analytics, read-only audit view, local setup | Retention/legal hold, backup and restore drill, email/SMS adapters, 60% coverage gate, accessibility/performance audit, public deployment security review |

No real victim data should be entered until the remaining privacy and security work is complete. A local timestamp is not a trusted timestamp. The mock OTP does not prove phone ownership. No police or platform submission occurs automatically.
