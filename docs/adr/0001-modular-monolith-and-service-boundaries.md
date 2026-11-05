# ADR 0001: Modular monolith API and separate clients

**Status:** Accepted for the prototype.

The API keeps authentication, case data, identity, audit, and future evidence access in one transactional boundary. The React PWA and future browser extension are independent clients. A future ML service will be independently deployable and will return suggestions only. This matches the source prompt's transaction and privacy needs without requiring paid infrastructure for local work.

The OvijogHub requirements override the generic Nirapod account and status designs: anonymous cases have no citizen account, staff MFA is mandatory, and the fixed Obhijughub status labels are used. SQLite is used only for isolated tests; PostgreSQL remains the target runtime.
