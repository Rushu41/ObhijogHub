# Deployment

Local PostgreSQL is defined in `docker-compose.yml`. Copy `.env.example` to `.env`, generate three distinct keys with `scripts/create_dev_secrets.py`, and replace the local database password before any shared deployment. The default Compose password is for loopback development only. Install API dependencies, run Alembic, bootstrap admin, and start API/web as described in the README.

The configured preview origins are:

- API: `https://api-nine-lake-73.vercel.app`
- Web: `https://web-sigma-six-yaayevjq50.vercel.app`

Set the web Vercel project root to `apps/web`; `.env.production` supplies the API origin. Set the API project root to `apps/api`; `pyproject.toml` explicitly points Vercel to `app.main:app`. No catch-all rewrite is used because Vercel's FastAPI runtime routes the original request path to the application.

Required API production variables are `DATABASE_URL`, `APP_ENV=production`, three distinct encryption/HMAC keys, `FRONTEND_ORIGIN=https://web-sigma-six-yaayevjq50.vercel.app`, `FRONTEND_ORIGINS=https://web-sigma-six-yaayevjq50.vercel.app`, `DEV_OTP_ENABLED=false`, `POLICE_PILOT_ENABLED=false`, `REQUIRE_CITIZEN_LOGIN=true`, and `IDENTITY_DOCUMENT_STORAGE_MODE=database`. Origins are exact and deduplicated; never use a wildcard. Do not set `POSTGRES_PASSWORD` separately unless the provider setup uses it. Run `alembic upgrade head` against the production database from a controlled migration job before deploying application code.

Hosted provider URLs beginning with `postgresql://` or `postgres://` are normalized to SQLAlchemy's `postgresql+psycopg://` scheme at startup. Store the external hosted URL only in Vercel environment variables; never commit it.

Vercel deployments always force NID documents into the encrypted database column because `/var/task` is read-only. `IDENTITY_DOCUMENT_STORAGE_MODE=file` remains available only for local or persistent private-server filesystems.

Vercel functions do not provide the installed local Tesseract executable. Text PDFs can still be parsed, but image/scanned-PDF OCR requires a private OCR worker or a deployment runtime that bundles Tesseract. Do not connect NID uploads to a public OCR API. Provider body-size limits can also be lower than the application 10 MB limit.

The supplied URLs are preview/demo endpoints, not approval for real victim data. Before live use, add rate limiting, real OTP, malware scanning, retention and appeal procedures, backups/restore drills, key rotation, legal review, and an independent privacy/security assessment.
