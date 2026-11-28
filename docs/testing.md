# Verification status (6 November 2026)

- API: `cd apps/api; python -m pytest -q --basetemp=.pytest-tmp` — 16 passed. Covers citizen identity uniqueness/encryption, false-report suspension/session revocation, witness consent, anonymous tracking, identity/mock OTP, staff MFA/roles, evidence integrity, draft/consent/workflow, severity/reopen, and HTTP routes. Local loopback access is required for FastAPI TestClient in this sandbox.
- API lint: `cd apps/api; python -m ruff check app tests` — passed.
- ML service: `cd apps/ml-service; python -m pytest -q` — 3 passed.
- Web: `cd apps/web; npm run build` — TypeScript and Vite build passed, including Three.js.
- Extension: `node --check apps/extension/popup.js`; manifest parses as JSON.
- Alembic: upgraded a clean temporary SQLite database through the citizen/NID/witness/enforcement migration. PostgreSQL live migration is rerun as part of local startup verification.

**Still unverified:** visual browser behavior at 360 px (the browser inspection tool could not connect to the local Vite server); offline mode in a real installed browser; WebGL appearance; accessibility; backup/restore; and performance. The source prompt's 60% backend coverage target has not been measured. Do not use this prototype for live sensitive reports or public deployment.

## Person 4 focused verification (28 November 2026)

- Web TypeScript: `cd apps/web; npm run typecheck` — passed after installing locked dependencies.
- Appeal API: `cd apps/api; .venv/Scripts/python.exe -m pytest -q tests/test_appeals.py` — 7 passed, 1 dependency deprecation warning.
- Reviewer appeal browser flow: `cd apps/web; npm run test:e2e -- --grep "reviewer can inspect"` with `E2E_PYTHON` set to the local virtual environment and `E2E_BROWSER_CHANNEL=chrome` — 1 passed. The test covers pending appeal loading, detail, overturn submission, and removal from the pending list with mocked browser API responses. The separate API tests cover authorization and the independent-review rule.
- Full staff browser matrix, complete API suite, and release gates remain to be run. The older results above are historical, not a current full-suite claim.
- Administrator support-directory browser flow: `cd apps/web; npm run test:e2e -- --grep "administrator can update"` with the same local Python and Chrome settings — 1 passed. Browser API responses are mocked; the test checks an authenticated PUT payload and refreshed entry state in the UI.
- Police pilot browser flows: `cd apps/web; npm run test:e2e -- --grep "police pilot|pilot identity"` with the same local Python and Chrome settings — 2 passed. Mocked responses check that a 503 disabled pilot differs from a retryable 500 failure and that revealed identity appears only in its case card and can be hidden. API tests cover the disabled pilot, role denial, and consent service; the full assigned-officer route denial matrix remains open.
- Reviewer queue browser flows: `cd apps/web; npm run test:e2e -- e2e/staff.spec.ts` with the same local Python and Chrome settings — 6 staff tests passed, including API offset/total paging and retry after a queue failure. Queue responses are mocked in the browser suite.
- Reviewer AI feedback browser flow: `cd apps/web; npm run test:e2e -- --grep "reviewer feedback on an AI"` with the same local Python and Chrome settings — 1 passed. Mocked responses check confirm/dismiss requests, returned review state, and unchanged case status. The complete `e2e/staff.spec.ts` suite was rerun: 7 passed.
- Real staff authentication smoke: `cd apps/web; npm run test:e2e -- --grep "real staff MFA login"` with the same local Python and Chrome settings — 1 passed against the disposable FastAPI database. It checks wrong TOTP rejection, reviewer login, administrator-route denial, logout revocation, and administrator browser login. The fixture generates random test passwords and TOTP secrets at runtime in a temporary file and deletes that file after loading; no test credential is committed. The complete staff suite was rerun: 8 passed.
