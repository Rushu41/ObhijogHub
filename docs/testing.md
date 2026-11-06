# Verification status (6 November 2026)

- API: `cd apps/api; python -m pytest -q --basetemp=.pytest-tmp` — 16 passed. Covers citizen identity uniqueness/encryption, false-report suspension/session revocation, witness consent, anonymous tracking, identity/mock OTP, staff MFA/roles, evidence integrity, draft/consent/workflow, severity/reopen, and HTTP routes. Local loopback access is required for FastAPI TestClient in this sandbox.
- API lint: `cd apps/api; python -m ruff check app tests` — passed.
- ML service: `cd apps/ml-service; python -m pytest -q` — 3 passed.
- Web: `cd apps/web; npm run build` — TypeScript and Vite build passed, including Three.js.
- Extension: `node --check apps/extension/popup.js`; manifest parses as JSON.
- Alembic: upgraded a clean temporary SQLite database through the citizen/NID/witness/enforcement migration. PostgreSQL live migration is rerun as part of local startup verification.

**Still unverified:** visual browser behavior at 360 px (the browser inspection tool could not connect to the local Vite server); offline mode in a real installed browser; WebGL appearance; accessibility; backup/restore; and performance. The source prompt's 60% backend coverage target has not been measured. Do not use this prototype for live sensitive reports or public deployment.
