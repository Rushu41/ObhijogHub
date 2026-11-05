# Deployment

Local PostgreSQL is defined in `docker-compose.yml`. Copy `.env.example` to `.env`, generate three distinct keys with `scripts/create_dev_secrets.py`, and replace the local database password before any shared deployment. The default Compose password is for loopback development only. Install API dependencies, run Alembic, bootstrap admin, and start API/web as described in the README.

For any non-local environment, place the API behind TLS 1.2+ termination, provision a managed PostgreSQL database, configure secret storage and rotation, disable `DEV_OTP_ENABLED`, add a real OTP provider, rate limiting, backups, and restore drills, then complete a privacy and security review. The current prototype must not be publicly deployed. Hosting free-tier availability and costs have not been checked.
