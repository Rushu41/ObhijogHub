# Delivery status (5 December 2026)

The repository is a **local student prototype**. It implements a report, review, evidence, consent and optional partner-pilot path, but it has not passed the source prompt's five production gates.

| Area | Implemented locally | Remaining before the source acceptance gate |
|---|---|---|
| Foundation | FastAPI, React, clean PostgreSQL 17 migration, citizen accounts, first-login encrypted NID onboarding, local OCR, six-word case access, staff TOTP/roles, Bangla-first UI | Real identity verification provider, appeal/recovery flow, security review |
| Evidence | Approved upload, encrypted immutable original, SHA-256 verification, local timestamp certificate, metadata-stripped image copy, audited staff reveal, witness invitations/statements, click-only MV3 capture/redaction UI | Trusted RFC 3161 provider, malware scan, stronger evaluated Bangla OCR, video sanitisation, verified extension-to-PWA transfer |
| AI and safety | Independent development heuristic service, versioned suggestions pending human review, configurable severity, victim severity escalation, 11 seeded categories and image/audio forensics with reasons ([media-forensics.md](media-forensics.md)) | Evaluated text model, locally validated forensic models and held-out metrics |
| Case workflow | Severity queue, decisions, internal notes, two-way messages, 30-day reopen, draft approval, English PDF pack, consent-gated identity/witness contact, feature-flagged police pilot, human-confirmed false-report threshold, citizen appeal and independently reviewed overturn | Duplicate linking, response clocks, full Bangla PDF, configured partner routing |
| Administration and release | Staff/unit/configuration APIs, in-app notices, aggregate analytics, read-only audit view, local setup, 79% locally measured API line coverage with a 60% CI gate | First remote CI run, retention/legal hold, backup and restore drill, email/SMS adapters, accessibility/performance audit, public deployment security review |

No real victim data should be entered until the remaining privacy and security work is complete. A local timestamp is not a trusted timestamp. The mock OTP does not prove phone ownership. No police or platform submission occurs automatically.

## Citizen Data Exposure Check (branch codex/exposure-check, not merged)

A new, citizen-only module lets an authenticated citizen check an email against XposedOrNot's breach index, register and verify domain ownership via DNS TXT, and save an opt-in monitoring subscription. Email checking and domain-ownership verification are fully functional and tested. Domain breach data and automated continuous monitoring are implemented end to end (adapter, scheduling, deduplication, alerts) but kept disabled until an authorized XposedOrNot domain/platform plan is configured, so they currently run as a documented no-op rather than a hidden failure. See [exposure-check.md](exposure-check.md) for the full design and limitations.

## Person 4 integration status

The administrator workspace currently supports unit creation, staff creation and listing, support-directory entry creation and editing, internal pilot routing, aggregate status/severity counts, and paged read-only audit entries. Units, staff, and audit entries can be loaded beyond the first page. Officer/supervisor creation requires a unit, and the shown-once TOTP setup secret can be hidden. The audit screen displays entries but does not claim hash-chain verification. Severity-rule, category, and legal-rule write endpoints exist, but the administrator workspace does not yet expose them. The API lacks administrator list endpoints for configuration records, so a complete edit-and-review interface needs a coordinated API contract. The public support-directory read endpoint returns active entries only; inactive entries cannot currently be reviewed in the administrator UI.

The reviewer workspace supports a paginated severity-ordered queue with whole-queue search and severity, status and overdue filters (proposed on branch codex/queue-filters, awaiting Person 1/2 agreement), case decisions, messages, notes, witness statements, deliberate evidence reveal with an explicit hide control and temporary image URL cleanup, AI suggestion feedback, human false-report findings, and pending appeal decisions. Without that branch, the API has no server-side queue filter contract and filtering is limited to the loaded page. Confirming or dismissing an AI suggestion does not change the case decision. Queue failures show a retry action. The API requires a different reviewer to decide an appeal. Focused staff browser tests pass; the full staff integration matrix remains open.

The police pilot workspace exists and remains disabled by default. It distinguishes a disabled pilot from an API failure, keeps consent-gated identity/contact reveals inside the matching case view, and requires a deliberate audited request for a sanitised evidence image. Sensitive image URLs are revoked when hidden, refreshed, or unmounted. The broader source-report features such as response clocks, supervisor reassignment, and external partner routing are not implemented or configured. Automated citizen and staff browser journeys, real pilot HTTP tests, and the local release checklist are in place. The full manual integration matrix and remote CI run remain open.

## Review response clocks (proposed)

On branch `codex/review-escalation`, not merged: configurable response deadlines and audited internal escalation are implemented with API and browser tests, but have no background scheduler and need Person 1/2 sign-off. Supervisor reassignment and external partner routing remain unimplemented. See [review-response.md](review-response.md).

