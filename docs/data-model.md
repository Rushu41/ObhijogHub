# Data model

The initial Alembic revision creates `cases`, `case_access`, `case_events`, `identities`, `otp_challenges`, `staff_users`, `staff_units`, `staff_sessions`, `consent_records`, and `audit_logs`. Primary keys are UUID strings except the ordered audit sequence. Case ID is a unique public reference; the database UUID is internal. `case_access` stores only an Argon2id hash and a failed-attempt lock. Level 1 cases have no identity row. `identities` stores encrypted phone/name/representative values, and a keyed HMAC for phone lookup. No NID field or IP field exists.

Status and severity constraints use the exact visible vocabulary. `case_events` records actor role, old and new status, reason, and timestamp. `audit_logs` chains ordered entries with SHA-256; no update/delete API exists. A production design requires externally anchored hashes and a tested retention policy. Indexes cover complaint ID, queue ordering, case events, identity phone lookup, OTP case, consent case, and session staff ID.

UTC timestamps are stored in the database; the web app formats dates in Asia/Dhaka. PostgreSQL should be used before real deployment.
