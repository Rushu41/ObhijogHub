# Environment values to set manually

Copy `.env.example` to `.env` in the repository root. The local application reads that file; keep it out of Git. These values are needed for a local demonstration:

| Variable | What to put in it |
|---|---|
| `POSTGRES_PASSWORD` | A new local database password. Use the same password in `DATABASE_URL`. |
| `DATABASE_URL` | Local: `postgresql+psycopg://obhijughub:<password>@localhost:5432/obhijughub`. Render/Neon-style `postgresql://` and `postgres://` URLs are normalized to Psycopg 3 automatically. URL-encode special characters in the password. |
| `IDENTITY_KEY_BASE64` | First unique 32-byte base64 key from `python scripts/create_dev_secrets.py`. |
| `EVIDENCE_KEY_BASE64` | Second unique 32-byte base64 key from the same command. |
| `PHONE_HMAC_KEY_BASE64` | Third unique 32-byte base64 key from the same command. |
| `APP_ENV` | `development` for local demo. Do not change to `production` without completing security deployment work. |
| `DEV_OTP_ENABLED` | `true` only for local demo. The code is returned in the API response; it does not verify phone ownership or send SMS. Use `false` for any shared deployment. |
| `FRONTEND_ORIGIN` | `http://localhost:5173` for local Vite web app. Set to the exact HTTPS web origin for a future deployment. |
| `FRONTEND_ORIGINS` | Comma-separated extra exact origins. The supplied Vercel web origin is the safe default; never use `*`. |
| `EVIDENCE_STORAGE_DIR` | Private local directory, e.g. `storage/evidence`; never serve this directory from a web server. |
| `IDENTITY_DOCUMENT_STORAGE_DIR` | Private local NID directory when storage mode is `file`. |
| `IDENTITY_DOCUMENT_STORAGE_MODE` | `file` locally. The application defaults to encrypted `database` storage for read-only/serverless filesystems; set it explicitly to `database` on Vercel. |
| `TESSERACT_CMD` | Local executable path, normally `C:\Program Files\Tesseract-OCR\tesseract.exe`. A serverless deployment needs its own OCR worker/runtime; never send an NID to an unapproved public OCR service. |
| `REQUIRE_CITIZEN_LOGIN` | Keep `true` to require registration and completed onboarding before report creation. |
| `POLICE_PILOT_ENABLED` | Keep `false`. A configured partner, privacy review, and pilot procedure are required before enabling it outside fictional demo data. |
| `ML_SERVICE_URL` | Leave blank to disable analysis. For local rule-based demo, use `http://127.0.0.1:8001` and start the ML service separately. |
| `ML_INTERNAL_TOKEN` | Optional for local demo; set the same long random secret for API and ML service if enabling analysis. Required outside development. |
| `EXPOSURE_KEY_BASE64` | Fourth unique 32-byte base64 key from `python scripts/create_dev_secrets.py`. Encrypts stored exposure-check emails; keep it distinct from the identity and evidence keys. |
| `EXPOSURE_HMAC_KEY_BASE64` | Fifth unique 32-byte base64 key from the same command. Used only for keyed lookup/deduplication of exposure emails, never for decryption. |
| `XON_BASE_URL` | `https://api.xposedornot.com`. The citizen email-check endpoint needs no API key. |
| `XON_EMAIL_CHECK_ENABLED` | `true` to allow the email breach check; `false` disables it and the UI shows a real service error instead of a false clean result. |
| `XON_EMAIL_DAILY_LIMIT` / `XON_EMAIL_HOURLY_LIMIT` / `XON_EMAIL_PER_SECOND_LIMIT` | Conservative application-side limits, shared globally across API instances through a database ledger, kept below the documented provider limits. |
| `XON_DOMAIN_MONITORING_ENABLED` / `XON_DOMAIN_API_KEY` / `XON_PLATFORM_API_KEY` | Leave disabled/blank. Domain breach monitoring requires a separately authorized XposedOrNot domain plan that is not configured in this prototype. |
| `CHAT_PROVIDERS` / `CHAT_GROQ_API_KEY` / `CHAT_GEMINI_API_KEY` (and `CHAT_GROQ_MODEL` / `CHAT_GEMINI_MODEL`) | Optional help assistant. Groq is tried first, then Gemini; blank keys are skipped and no keys means written answers only. Never commit the keys; see [chatbot.md](chatbot.md). |
| `XON_CONTINUOUS_MONITORING_ENABLED` | Leave `false`. Citizens can still save monitoring subscriptions; automated checks only run once this and an authorized plan exist. |

Set `BOOTSTRAP_ADMIN_PASSWORD` as a **temporary terminal environment variable** immediately before `python scripts/bootstrap_admin.py --email admin@example.test`. It must have at least 16 characters. In PowerShell: `$env:BOOTSTRAP_ADMIN_PASSWORD = 'your unique long password'`. Clear it after bootstrap: `Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD`. The script shows the TOTP setup secret once; add it to an authenticator app and store it securely. Do not put the bootstrap password in `.env` or commit it.

The web app uses `VITE_API_URL` only if the API is not at `http://localhost:8000`. Production is configured for `https://api-nine-lake-73.vercel.app`; local overrides belong in `apps/web/.env.local`. Vite variables are public; never put secrets in `VITE_` variables.

No SMS, email, malware scanner, RFC 3161 timestamp, external police, or hosting provider key is needed for the current local prototype. Those integrations are not active. Do not invent values for them or assume a paid account exists.
