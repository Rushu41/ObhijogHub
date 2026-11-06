# Data model

The migrations create the case, evidence, review, workflow, support, prediction, staff, consent and audit tables plus `citizen_users`, `citizen_sessions`, `citizen_profiles`, `citizen_identity_documents`, `witness_invites`, and `false_report_findings`. Primary keys are UUID strings except the ordered audit sequence. `case_access` stores only an Argon2id hash and a failed-attempt lock.

Citizen profile fields and NID numbers use encrypted blobs. Uniqueness uses a keyed NID HMAC; the plaintext NID is not indexed or exposed. Documents are encrypted either in private file storage (`file`) or in PostgreSQL (`database`, suitable for an ephemeral serverless filesystem). Witness statements/contact values are encrypted. Contact consent, one-time invitation token hashes, reviewer findings, suspension state, legal-review flag, and session revocation are explicit fields. No IP field exists.

Status and severity constraints use the exact visible vocabulary. `case_events` records actor role, old and new status, reason, and timestamp. `audit_logs` chains ordered entries with SHA-256; no update/delete API exists. A production design requires externally anchored hashes and a tested retention policy. Indexes cover complaint ID, queue ordering, case events, identity phone lookup, OTP case, consent case, and session staff ID.

UTC timestamps are stored in the database; the web app formats dates in Asia/Dhaka. PostgreSQL should be used before real deployment.
