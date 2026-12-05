# Obhijughub

Bangla-first local prototype for confidential cyberbullying reports in Bangladesh. This is a student prototype, not an emergency or police service.

## Local setup

1. Follow [the exact environment checklist](docs/environment.md). Run `python scripts/create_dev_secrets.py` for three development keys. Install Tesseract OCR for NID images; on Windows the supported local path is `C:\Program Files\Tesseract-OCR\tesseract.exe`.
2. Start PostgreSQL: `docker compose up -d db` (Docker Desktop required).
3. Install API dependencies: `python -m pip install -e "apps/api[dev]"`.
4. Run migrations: `cd apps/api; alembic upgrade head; cd ../..`.
5. Seed public demo configuration: `python scripts/seed_demo_data.py`.
6. Bootstrap an administrator: set a temporary `BOOTSTRAP_ADMIN_PASSWORD` terminal variable, then run `python scripts/bootstrap_admin.py --email admin@example.test`. Add the setup secret printed once to an authenticator app and clear the terminal variable.
7. Start the API: `uvicorn app.main:app --app-dir apps/api --reload`.
8. Install and start the web app in another terminal: `cd apps/web; npm install; npm run dev`.

After initial setup, start both local servers in the background with `powershell -ExecutionPolicy Bypass -File scripts/start_local.ps1`. Runtime logs are written under the ignored `storage/runtime` directory.

The API is at `http://localhost:8000` with OpenAPI at `/docs`; the web app is at `http://localhost:5173`. New reports require a citizen account and first-login NID onboarding. OCR proposes a number but the citizen must verify every digit. NID/profile/witness data is encrypted and never appears in the reviewer queue. Development OTP is a clearly marked mock. Real SMS, email, malware scanning, trusted timestamping, and police integration are unconfigured.

Optional rule-based demo analysis: install `python -m pip install -e "apps/ml-service[dev]"`, set `ML_SERVICE_URL=http://127.0.0.1:8001` in `.env`, and start `uvicorn app.main:app --app-dir apps/ml-service --port 8001` in another terminal. Restart the API after changing `.env`. To inspect the browser extension, see [its README](apps/extension/README.md). The front-page Three.js shield is decorative and has a static fallback for devices without WebGL or with reduced motion.

## Tests and scope

Run `cd apps/api; python -m pytest -q` for API tests with isolated SQLite databases. The [verification workflow](.github/workflows/verify.yml) runs API, ML, web, browser, and fresh PostgreSQL migration/seed checks on pull requests to `main`; it does not deploy anything. See [the delivery status](docs/phase-plan.md), [test status](docs/testing.md), and [security limits](docs/security-privacy.md). Never enter real victim data into a demo instance. This prototype has not had a security audit or legal review.
