# Verification status (6 November 2026)

- API: `cd apps/api; python -m pytest -q --basetemp=./.tmp/pytest` — 13 passed. Covers anonymous tracking, identity encryption/mock OTP, staff MFA/roles, evidence integrity/sanitised derivative, draft/consent/workflow, victim severity escalation/reopen, and HTTP routes. Local loopback access is required for FastAPI TestClient in this sandbox.
- API lint: `cd apps/api; python -m ruff check app tests` — passed.
- ML service: `cd apps/ml-service; python -m pytest -q` — 3 passed.
- Web: `cd apps/web; npm run build` — TypeScript and Vite build passed, including Three.js.
- Extension: `node --check apps/extension/popup.js`; manifest parses as JSON.
- Alembic: upgraded a clean PostgreSQL 17 `obhijughub` database through all seven migrations, and separately upgraded a clean temporary SQLite database. Seed data loaded successfully after the PostgreSQL migration.

**Still unverified:** visual browser behavior at 360 px (the browser inspection tool could not connect to the local Vite server); offline mode in a real installed browser; WebGL appearance; accessibility; backup/restore; and performance. The source prompt's 60% backend coverage target has not been measured. Do not use this prototype for live sensitive reports or public deployment.
