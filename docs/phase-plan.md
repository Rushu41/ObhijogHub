# Delivery status (28 November 2026)

The repository is a **local student prototype**. It implements a report, review, evidence, consent and optional partner-pilot path, but it has not passed the source prompt's five production gates.

| Area | Implemented locally | Remaining before the source acceptance gate |
|---|---|---|
| Foundation | FastAPI, React, clean PostgreSQL 17 migration, citizen accounts, first-login encrypted NID onboarding, local OCR, six-word case access, staff TOTP/roles, Bangla-first UI | Real identity verification provider, appeal/recovery flow, security review |
| Evidence | Approved upload, encrypted immutable original, SHA-256 verification, local timestamp certificate, metadata-stripped image copy, audited staff reveal, witness invitations/statements, click-only MV3 capture/redaction UI | Trusted RFC 3161 provider, malware scan, stronger evaluated Bangla OCR, video sanitisation, verified extension-to-PWA transfer |
| AI and safety | Independent development heuristic service, versioned suggestions pending human review, configurable severity, victim severity escalation and 11 seeded categories | Image forensics (EXIF/ELA), evaluated model and held-out metrics |
| Case workflow | Severity queue, decisions, internal notes, two-way messages, 30-day reopen, draft approval, English PDF pack, consent-gated identity/witness contact, feature-flagged police pilot, human-confirmed false-report threshold, citizen appeal and independently reviewed overturn | Duplicate linking, response clocks, full Bangla PDF, configured partner routing |
| Administration and release | Staff/unit/configuration APIs, in-app notices, aggregate analytics, read-only audit view, local setup | Retention/legal hold, backup and restore drill, email/SMS adapters, 60% coverage gate, accessibility/performance audit, public deployment security review |

No real victim data should be entered until the remaining privacy and security work is complete. A local timestamp is not a trusted timestamp. The mock OTP does not prove phone ownership. No police or platform submission occurs automatically.

## Person 4 integration status

The administrator workspace currently supports unit creation, staff creation and listing, support-directory entry creation and editing, internal pilot routing, aggregate status/severity counts, and read-only audit entries. Severity-rule, category, and legal-rule write endpoints exist, but the administrator workspace does not yet expose them. The API lacks administrator list endpoints for configuration records, so a complete edit-and-review interface needs a coordinated API contract. The public support-directory read endpoint returns active entries only; inactive entries cannot currently be reviewed in the administrator UI.

The reviewer workspace supports a paginated severity-ordered queue, case decisions, messages, notes, witness statements, deliberate evidence reveal with an explicit hide control and temporary image URL cleanup, AI suggestion feedback, human false-report findings, and pending appeal decisions. Confirming or dismissing an AI suggestion does not change the case decision. Queue failures show a retry action. The API requires a different reviewer to decide an appeal. Focused staff browser tests pass; the full staff integration matrix remains open.

The police pilot workspace exists and remains disabled by default. It distinguishes a disabled pilot from an API failure, keeps consent-gated identity/contact reveals inside the matching case view, and requires a deliberate audited request for a sanitised evidence image. Sensitive image URLs are revoked when hidden, refreshed, or unmounted. The broader source-report features such as response clocks, supervisor reassignment, and external partner routing are not implemented or configured. Focused browser tests cover reviewer appeals, administrator support editing, and police pilot states; a disposable-API smoke test covers staff TOTP, role denial, and session revocation. The full Person 4 integration matrix and release checklist remain unfinished.
