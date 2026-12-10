# API contracts

OpenAPI at `/docs` is the executable schema. All endpoints use `/api/v1` and JSON. FastAPI validation errors use its standard `detail` shape.

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /health` | Public | Liveness only |
| `GET /support/legal-references` | Public | Current official Bangladesh source links and bilingual titles by abuse category. The web capture review matches references locally. |
| `POST /citizens/register` / `login` / `logout` | Public / citizen bearer | Citizen account and revocable one-hour session |
| `POST /citizens/onboarding/nid/extract` | Citizen bearer | Encrypt NID document and return a local-OCR candidate |
| `POST /citizens/onboarding/complete` | Citizen bearer | Confirm unique NID and encrypted profile fields |
| `POST /citizens/cases` | Onboarded citizen bearer | Create case; returns ID and passphrase once |
| `POST /exposure/email/check` | Citizen bearer | Server-side XposedOrNot email breach check; see [exposure-check.md](exposure-check.md) |
| `GET /exposure/email/checks` | Citizen bearer | List the citizen's saved past checks |
| `GET`/`POST /exposure/email/monitoring` | Citizen bearer | List/enable monitoring for the citizen's own account email |
| `PUT /exposure/email/monitoring/{id}` | Citizen bearer, owner only | Pause/resume/disable a monitoring subscription |
| `POST /exposure/email/monitoring/{id}/delete` | Citizen bearer, owner only | Delete a monitoring subscription and its events/alerts |
| `GET /exposure/alerts` | Citizen bearer | List the citizen's exposure alerts |
| `GET`/`POST /exposure/domains` | Citizen bearer | List/register a domain; returns a one-time DNS verification token |
| `POST /exposure/domains/{id}/verify` | Citizen bearer, owner only | Server-side DNS TXT ownership verification |
| `POST /exposure/domains/{id}/regenerate-token` | Citizen bearer, owner only | Issue a new verification token |
| `GET /exposure/domains/{id}` | Citizen bearer, owner only, verified domain | Domain dashboard; reports `provider_authorized: false` until configured |
| `POST /admin/exposure-monitoring/run` | Administrator bearer | Run one monitoring sweep; no-op unless continuous monitoring is authorized |
| `POST /cases/anonymous` | Disabled by default | Legacy local-only anonymous creation path |
| `POST /cases/track` | Case ID and passphrase in body | View case and status timeline |
| `POST /cases/identity/otp/start` | Case credentials | Start development mock OTP; real provider unconfigured |
| `POST /cases/identity/otp/verify` | Case credentials and challenge | Verify code (max 3 attempts) |
| `POST /cases/identity/upgrade` | Case credentials and verified challenge | Store Level 2/3 identity |
| `POST /staff/login` | Staff password and TOTP | Issue one-hour bearer session |
| `POST /staff/logout` | Staff bearer | Revoke session |
| `GET /staff/me` | Staff bearer | Current staff identity and role |
| `POST /staff/users` | Administrator bearer | Create staff, return TOTP setup secret once |
| `POST /citizens/cases/{complaint_id}/witnesses` | Case-owning citizen | Create a one-time witness invitation |
| `GET/POST /witness/invitations/{token}` | Invitation token | Witness reads context and submits their own statement/consent |
| `POST /review/cases/{id}/false-report` | Reviewer/administrator | Human-confirmed finding; fifth in 30 days suspends and flags legal review |
| `GET /police/cases/{id}/witnesses` | Assigned pilot officer | Read statements; contact reveal requires witness consent and is audited |

NID numbers and documents are encrypted and never returned to staff queues. OCR is only a candidate and the citizen must confirm it. Passphrases and bearer tokens must use HTTPS outside localhost. Rate limiting, legal review, retention approval, and a security audit are still required before accepting real victim data.

## Pending administrator read contracts

The administrator API can write support entries, severity rules, legal rules, and existing categories, but it does not expose all records for a complete edit-and-review interface. A backend contract is needed for administrator-only paginated reads of support entries (including inactive entries), severity rules (including active state and version), legal rules (including effective date and reviewer sign-off), and categories (including inactive entries). Responses must exclude citizen identity, case details, NID data, and evidence. Each route needs a server-side administrator role check and authorization tests before the UI treats it as complete.

The administrator audit endpoint returns entry excerpts and hashes but no previous hash or server-side chain-verification result. The UI labels them as recorded entries and cannot attest chain integrity. Reviewer queue filtering is limited to the 20 items returned for one page on main; the proposed queue-filter contract below adds validated server-side parameters and a filtered total.

## Proposed review response contract (branch codex/review-escalation)

Admin-only, MFA-gated routes: `GET/PUT /admin/review-response-targets` (per-severity hours, each change audited with a reason) and `POST /admin/review-escalations/run` (records internal escalations for overdue reports; no automatic police or platform submission). Reviewer queue and detail add `review_due_at`, `review_overdue` and `review_escalated_at`. Reopening resets the clock. Persons 1 and 2 must agree to this contract and migration `f72ab56e018c` before merge. Details: [review-response.md](review-response.md).


## Proposed reviewer queue filters (branch codex/queue-filters)

`GET /review/queue` keeps `limit` (1-50) and `offset` and adds optional query parameters, all combined with AND:

- `q`: up to 80 characters; case-insensitive substring match on title or complaint ID. `%`, `_` and `\` are matched literally.
- `severity`: `Critical`, `High`, `Medium` or `Low`.
- `status`: `Submitted` or `Reviewed`. The queue never includes other statuses.
- `overdue`: `true` returns submitted cases past their configured response target; `false` returns everything else, including cases whose severity has no target.

Invalid values return 422. `total` is the count after filtering, so paging works on the filtered set. The route keeps the existing reviewer/administrator role check, and responses carry no new fields, so no identity, NID or evidence data is added. Persons 1 and 2 must agree before merge. Search is a simple substring match with no index; add one if the queue grows large.

