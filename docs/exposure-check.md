# Citizen Data Exposure Check

A new, authenticated-citizen-only module that checks whether an email address
has appeared in known public data breaches (via XposedOrNot), and lets a
citizen register and verify ownership of a domain and opt into continuous
monitoring. It is accessed through a new header item (Bangla: তথ্য ফাঁস
পরীক্ষা, English: Exposure Check) at `/#exposure`.

## Access control

- Every route is under `/api/v1/exposure/*` and requires `require_citizen`,
  the same dependency used by `citizens.py`. Staff bearer tokens are rejected
  with 401 because they are not citizen sessions; there is no route by which
  a reviewer, officer, supervisor, or administrator account can read another
  citizen's exposure data.
- A guest who clicks the header item is sent to the existing citizen
  login/registration screen; a successful sign-in returns them to
  `/#exposure` instead of the report flow. Anonymous complaint submission is
  untouched: the exposure module is additive and does not change
  `citizens.py`, `cases.py`, or the anonymous tracking flow.
- Every citizen action (IDs, pause/resume/disable, delete) is scoped to
  `citizen_id` and returns 404 rather than 403 for another citizen's records,
  to avoid confirming that a given ID exists.

## Email breach search

- `POST /exposure/email/check` requires `confirmed_authorized: true` (the
  on-page checkbox) and a valid email; it calls
  `GET https://api.xposedornot.com/v1/check-email/{email}?details=true`
  from the backend only — the browser never talks to XposedOrNot directly.
- Results are normalized into breach name, categories, date, verification
  status, and a reference URL where the provider supplies them. Passwords
  are never returned; only the category name (e.g. "Passwords") is kept.
- A one-time check is **not** persisted unless the citizen checks "Save this
  result to my account". When saved, only an HMAC fingerprint and an
  encrypted copy of the email and summary are stored (`exposure_checks`).
- Provider failures (timeout, 5xx, malformed JSON) return HTTP 503 with a
  real error message; a provider 429 and the application's own local rate
  limit both return HTTP 429. None of these are ever displayed as a false
  "no exposure found" result.
- Every outbound provider call is also checked against a shared,
  database-backed rate limiter (`ProviderRequestLog` + a PostgreSQL advisory
  lock) using conservative local limits well below the documented provider
  limits, because the provider sees one shared outbound IP across every API
  instance.

## Domain registration and verification

- `POST /exposure/domains` creates a `MonitoredDomain` row and a
  cryptographically random, single-use `DomainVerification` token (72-hour
  expiry) and returns the exact DNS TXT record to publish:
  `ovijoghub-verification=<token>` at host `@`.
- `POST /exposure/domains/{id}/verify` performs a server-side DNS TXT lookup
  (`dnspython`) and marks the domain verified only if the exact token is
  present. An expired or missing token returns a clear failure rather than a
  false success. A domain already verified by another citizen cannot be
  re-registered (409).
- Verifying domain ownership to OvijoghHub **never** issues or implies an
  XposedOrNot domain API key. The domain's exposure dashboard
  (`GET /exposure/domains/{id}`) explicitly reports
  `provider_authorized: false` and explains that an administrator must
  configure an authorized XposedOrNot domain plan (`XON_DOMAIN_API_KEY` /
  `XON_PLATFORM_API_KEY`, gated by `XON_DOMAIN_MONITORING_ENABLED`) before any
  breach data for the domain can be requested. The code never substitutes the
  public breach-catalogue search for the authorized
  `POST /v1/domain-breaches/` customer endpoint.

## Continuous monitoring

- A citizen can only enable monitoring for their **own, already
  authenticated account email** (`enable_email_monitoring`), because this
  repository has no outbound email/SMS sender to confirm a separate address.
- Monitoring subscriptions (`MonitoredEmail`) can be paused, resumed,
  disabled, or deleted at any time; deleting removes the subscription and
  every associated `ExposureEvent`/`ExposureAlert`.
- `run_email_monitoring_sweep` (services/exposure_monitoring.py) implements
  the full workflow — due-subscription selection, provider rate-limit
  reservation, per-breach deduplication via a stable `dedup_key`, and one
  `ExposureAlert` per genuinely new exposure — but is a documented **no-op**
  unless `XON_CONTINUOUS_MONITORING_ENABLED=true`. There is no background
  scheduler/cron in this repository; an administrator triggers one sweep via
  `POST /admin/exposure-monitoring/run`, the same pattern already used for
  the review-response escalation sweep. The UI never claims monitoring is
  active when it is not: `monitoring_authorized` is returned on every
  relevant response and shown as an explicit warning when false.
- Alert text is privacy-safe and generic ("Your security monitoring has
  detected a new exposure. Log in to OvijogHub to review the details.") and
  never includes the breach name or the monitored email.

## Provider integration architecture

`services/xposedornot.py` isolates all XposedOrNot HTTP calls and response
parsing behind two functions (`check_email`, `check_domain`) and typed result
objects, independent of `services/exposure.py` (business logic) and
`services/exposure_monitoring.py` (scheduling/dedup/alerts). Adding another
breach-intelligence provider later means adding another adapter module with
the same return shapes; it does not require touching the routes, models, or
monitoring sweep.

## Database

New tables (migration `a1b2c3d4e5f6`): `monitored_emails`,
`monitored_domains`, `domain_verifications`, `exposure_checks`,
`exposure_events`, `exposure_monitoring_runs`, `exposure_alerts`, and
`provider_request_log` (the shared rate-limit ledger). Emails are encrypted
with `EXPOSURE_KEY_BASE64`, distinct from the identity and evidence keys, and
looked up by an `EXPOSURE_HMAC_KEY_BASE64`-keyed fingerprint. No NID data is
touched by this module.

## Known limitations

- No background scheduler exists; the monitoring sweep only runs when an
  administrator presses the button, and automated monitoring is disabled by
  default pending provider authorization.
- Domain breach data is never available without a paid, authorized
  XposedOrNot domain/platform plan; this prototype only verifies ownership.
- Email/SMS opt-in notification channels described in the brief are not
  wired up; alerts are in-app only (`ExposureAlert`), consistent with the
  existing `Notification` model's case-scoped, in-app-only design.
- Image exposure / reverse image search is intentionally not implemented.
  The module is structured (`services/xposedornot.py`,
  `services/exposure_monitoring.py`, a dedicated `exposure.py` route file,
  dedicated models) so a future image-exposure adapter and events table can
  be added without restructuring this module.
