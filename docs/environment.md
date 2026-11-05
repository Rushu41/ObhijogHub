# Environment values to set manually

Copy `.env.example` to `.env` in the repository root. The local application reads that file; keep it out of Git. These values are needed for a local demonstration:

| Variable | What to put in it |
|---|---|
| `POSTGRES_PASSWORD` | A new local database password. Use the same password in `DATABASE_URL`. |
| `DATABASE_URL` | `postgresql+psycopg://obhijughub:<password>@localhost:5432/obhijughub`. URL-encode special characters in the password. |
| `IDENTITY_KEY_BASE64` | First unique 32-byte base64 key from `python scripts/create_dev_secrets.py`. |
| `EVIDENCE_KEY_BASE64` | Second unique 32-byte base64 key from the same command. |
| `PHONE_HMAC_KEY_BASE64` | Third unique 32-byte base64 key from the same command. |
| `APP_ENV` | `development` for local demo. Do not change to `production` without completing security deployment work. |
| `DEV_OTP_ENABLED` | `true` only for local demo. The code is returned in the API response; it does not verify phone ownership or send SMS. Use `false` for any shared deployment. |
| `FRONTEND_ORIGIN` | `http://localhost:5173` for local Vite web app. Set to the exact HTTPS web origin for a future deployment. |
| `EVIDENCE_STORAGE_DIR` | Private local directory, e.g. `storage/evidence`; never serve this directory from a web server. |
| `POLICE_PILOT_ENABLED` | Keep `false`. A configured partner, privacy review, and pilot procedure are required before enabling it outside fictional demo data. |
| `ML_SERVICE_URL` | Leave blank to disable analysis. For local rule-based demo, use `http://127.0.0.1:8001` and start the ML service separately. |
| `ML_INTERNAL_TOKEN` | Optional for local demo; set the same long random secret for API and ML service if enabling analysis. Required outside development. |

Set `BOOTSTRAP_ADMIN_PASSWORD` as a **temporary terminal environment variable** immediately before `python scripts/bootstrap_admin.py --email admin@example.test`. It must have at least 16 characters. In PowerShell: `$env:BOOTSTRAP_ADMIN_PASSWORD = 'your unique long password'`. Clear it after bootstrap: `Remove-Item Env:BOOTSTRAP_ADMIN_PASSWORD`. The script shows the TOTP setup secret once; add it to an authenticator app and store it securely. Do not put the bootstrap password in `.env` or commit it.

The web app uses `VITE_API_URL` only if the API is not at `http://localhost:8000`. Put `VITE_API_URL=https://your-api-origin` in `apps/web/.env.local` when needed. Vite variables are public; never put secrets in `VITE_` variables.

No SMS, email, malware scanner, RFC 3161 timestamp, external police, or hosting provider key is needed for the current local prototype. Those integrations are not active. Do not invent values for them or assume a paid account exists.
