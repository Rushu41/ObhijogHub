# API contracts

OpenAPI at `/docs` is the executable schema. All endpoints use `/api/v1` and JSON. FastAPI validation errors use its standard `detail` shape.

| Endpoint | Access | Purpose |
|---|---|---|
| `GET /health` | Public | Liveness only |
| `POST /cases/anonymous` | Public | Create case; returns ID and passphrase once |
| `POST /cases/track` | Case ID and passphrase in body | View case and status timeline |
| `POST /cases/identity/otp/start` | Case credentials | Start development mock OTP; real provider unconfigured |
| `POST /cases/identity/otp/verify` | Case credentials and challenge | Verify code (max 3 attempts) |
| `POST /cases/identity/upgrade` | Case credentials and verified challenge | Store Level 2/3 identity |
| `POST /staff/login` | Staff password and TOTP | Issue one-hour bearer session |
| `POST /staff/logout` | Staff bearer | Revoke session |
| `GET /staff/me` | Staff bearer | Current staff identity and role |
| `POST /staff/users` | Administrator bearer | Create staff, return TOTP setup secret once |

No route accepts an NID. No route provides identity release, evidence, reviewer queue, or police operations yet. Passphrases and staff session tokens must be transmitted over HTTPS outside localhost. The API does not currently provide rate limiting for submissions or staff login and is not safe for public exposure.
