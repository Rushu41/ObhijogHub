# Architecture

```mermaid
flowchart LR
  Citizen[Citizen browser / PWA] -->|HTTPS JSON| API[FastAPI modular monolith]
  Staff[Staff browser] -->|MFA bearer session| API
  API --> PG[(PostgreSQL)]
  API -. planned .-> Storage[(Encrypted private evidence storage)]
  API -. planned .-> ML[Independent ML service]
  Extension[User-click extension] -. planned approved transfer .-> Citizen
```

The React/Vite client and FastAPI API are independently deployable. The API owns case access, staff roles, identity encryption, OTP challenges, status events, and audit records. Its service functions own business rules; routes validate and call services. PostgreSQL is the intended runtime database. Tests use SQLite for isolated service checks; PostgreSQL migration execution remains unverified in this environment because Docker Desktop is unavailable.

Trust boundaries: anonymous clients provide ID and passphrase for every case request; staff provide a 60-minute opaque bearer token issued only after password and TOTP checks. The browser stores staff tokens only in React memory and never persists the anonymous passphrase. The database stores Argon2id hashes and encrypted phone data; keys come from environment variables. Local development mock OTP returns the code in the API response and sends no SMS. It is unsuitable for public deployment.

The current implementation is a foundation slice, not the complete architecture in the source prompt. See [phase plan](phase-plan.md). Architecture decision [0001](adr/0001-modular-monolith-and-service-boundaries.md) records the boundary choice.
