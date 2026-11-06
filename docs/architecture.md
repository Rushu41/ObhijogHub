# Architecture

```mermaid
flowchart LR
  Citizen[Citizen browser / PWA] -->|HTTPS JSON| API[FastAPI modular monolith]
  Staff[Staff browser] -->|MFA bearer session| API
  API --> PG[(PostgreSQL)]
  API --> Storage[(Encrypted private document/evidence storage)]
  API --> ML[Optional independent heuristic service]
  Extension[User-click extension] -. approved transfer .-> Citizen
```

The React/Vite client and FastAPI API are independently deployable. The API owns citizen/staff sessions, onboarding, encrypted identity and NID storage, cases, witnesses, reviewer findings, consent, status events, and audit records. PostgreSQL is the intended runtime database; a clean local PostgreSQL 17 migration and a separate SQLite migration have been verified.

Trust boundaries: new report creation requires a 60-minute citizen bearer session and completed onboarding; case tracking still uses complaint ID and passphrase. Staff provide a separate 60-minute bearer token issued only after password and TOTP checks. Browser tokens remain in React memory. Passwords use Argon2id, opaque session tokens are stored as hashes, and identity/evidence use distinct environment keys.

The current implementation is a foundation slice, not the complete architecture in the source prompt. See [phase plan](phase-plan.md). Architecture decision [0001](adr/0001-modular-monolith-and-service-boundaries.md) records the boundary choice.
