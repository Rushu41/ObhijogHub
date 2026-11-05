# Security and privacy

## Implemented controls

- Passphrases and staff passwords use Argon2id; six words are selected independently with a cryptographic RNG from a 2,048-word list (66 bits).
- Anonymous lookup requires both complaint ID and passphrase. Five wrong attempts lock a case access record for 15 minutes. No anonymous structured identity or IP address is persisted.
- Identity fields use AES-256-GCM under `IDENTITY_KEY_BASE64`. Normalized phone lookup uses keyed HMAC-SHA-256 under a separate `PHONE_HMAC_KEY_BASE64`. The actual phone is encrypted because OTP/contact workflows need it. No plaintext phone is stored in general-purpose tables or logs.
- Staff accounts are created by administrators or the one-time bootstrap script. Login requires password and TOTP. Opaque bearer sessions are stored as SHA-256 hashes, expire after one hour, and can be revoked.
- Approved originals are encrypted in private local storage, SHA-256 sealed, and hash-checked on download or staff reveal. Image derivatives are re-encoded without EXIF/location metadata. Staff reveal is deliberate and audited. No normal API overwrites a sealed original.
- Case-specific consent gates identity disclosure to the assigned officer. The police pilot is off by default. Audit entries are hash chained and exposed read-only to administrators.
- The service worker caches only the public shell and static assets. It does not cache case or API responses.
- Database queries use SQLAlchemy parameters; Pydantic constrains input sizes. React escapes text by default. CORS allows only the configured frontend origin.

## Development-only behavior and gaps

The mock OTP returns the code to the caller, so it does **not** verify phone ownership. Evidence upload is restricted to development until a malware scanner and private production storage exist. No RFC 3161 provider is configured: evidence timestamps are labelled local server time. There is no tested backup/restore, retention/legal hold workflow, rate limiter for every sensitive endpoint, key rotation procedure, external audit anchoring, image forensics, or security review. The extension's OCR is experimental and browser-dependent. Do not expose this deployment publicly or enter real victim data.
