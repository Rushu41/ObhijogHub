# Security and privacy

## Implemented controls

- Passphrases and staff passwords use Argon2id; six words are selected independently with a cryptographic RNG from a 2,048-word list (66 bits).
- Anonymous lookup requires both complaint ID and passphrase. Five wrong attempts lock a case access record for 15 minutes. No anonymous structured identity or IP address is persisted.
- Identity fields use AES-256-GCM under `IDENTITY_KEY_BASE64`. Normalized phone lookup uses keyed HMAC-SHA-256 under a separate `PHONE_HMAC_KEY_BASE64`. The actual phone is encrypted because OTP/contact workflows need it. No plaintext phone is stored in general-purpose tables or logs.
- Citizen passwords use Argon2id. NID documents, numbers, profile data, witness statements, and witness contact are encrypted. A keyed NID fingerprint enforces one account per NID without exposing the number. OCR runs locally and is always citizen-confirmed.
- Staff accounts are created by administrators or the one-time bootstrap script. Login requires password and TOTP. Opaque bearer sessions are stored as SHA-256 hashes, expire after one hour, and can be revoked.
- Approved originals are encrypted in private local storage, SHA-256 sealed, and hash-checked on download or staff reveal. Image derivatives are re-encoded without EXIF/location metadata. Staff reveal is deliberate and audited. No normal API overwrites a sealed original.
- Case-specific consent gates identity disclosure to the assigned officer. The police pilot is off by default. Audit entries are hash chained and exposed read-only to administrators.
- The service worker caches only the public shell and static assets. It does not cache case or API responses.
- Database queries use SQLAlchemy parameters; Pydantic constrains input sizes. React escapes text by default. CORS allows only the configured frontend origin.

## Development-only behavior and gaps

The mock OTP returns the code to the caller, so it does **not** verify phone ownership. Tesseract OCR is heuristic and does not authenticate a document; manual confirmation is required. The five-finding threshold is a platform-account safeguard with a human appeal/overturn path; its legal-review procedure still needs approval before live use. No RFC 3161 provider is configured. There is no tested backup/restore, retention/legal hold workflow, complete rate limiting, key rotation procedure, external audit anchoring, malware scanner, validated forensic models (the current checks are heuristics; see media-forensics.md), or security review. Do not enter real victim data into the current public preview.
