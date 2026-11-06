# ADR 0001: Modular monolith API and separate clients

**Status:** Accepted for the prototype.

The API keeps authentication, case data, identity, audit, and future evidence access in one transactional boundary. The React PWA and future browser extension are independent clients. A future ML service will be independently deployable and will return suggestions only. This matches the source prompt's transaction and privacy needs without requiring paid infrastructure for local work.

The original OvijogHub slice used anonymous cases. The current product decision requires citizen accounts and verified first-login onboarding for new reports while retaining complaint-ID/passphrase tracking for compatibility. Staff MFA remains mandatory and PostgreSQL remains the target runtime; SQLite is used only for isolated tests.
