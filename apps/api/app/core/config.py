from functools import lru_cache
from pathlib import Path

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    database_url: str = (
        "postgresql+psycopg://obhijughub:change-me-local-only@localhost:5432/obhijughub"
    )
    identity_key_base64: str = ""
    evidence_key_base64: str = ""
    phone_hmac_key_base64: str = ""
    dev_otp_enabled: bool = False
    frontend_origin: str = "http://localhost:5173"
    frontend_origins: str = "https://web-sigma-six-yaayevjq50.vercel.app"
    police_pilot_enabled: bool = False
    evidence_storage_dir: str = "storage/evidence"
    identity_document_storage_dir: str = "storage/identity-documents"
    # Database storage is the safe portable default for read-only/serverless filesystems.
    # Local development explicitly opts into file mode through .env.example.
    identity_document_storage_mode: str = "database"
    tesseract_cmd: str = ""
    require_citizen_login: bool = True
    ml_service_url: str = ""
    ml_internal_token: str = ""
    exposure_key_base64: str = ""
    exposure_hmac_key_base64: str = ""
    xon_base_url: str = "https://api.xposedornot.com"
    xon_email_check_enabled: bool = True
    xon_email_check_details: bool = True
    xon_email_daily_limit: int = 80
    xon_email_hourly_limit: int = 20
    xon_email_per_second_limit: int = 1
    xon_domain_monitoring_enabled: bool = False
    xon_continuous_monitoring_enabled: bool = False
    xon_domain_api_key: str = ""
    xon_platform_api_key: str = ""
    # Optional help chatbot. Providers are tried in this order; one without a key is skipped.
    # With no key at all the assistant gives written answers only. See docs/chatbot.md.
    chat_providers: str = "groq,gemini"
    chat_groq_api_key: str = ""
    chat_groq_model: str = ""
    chat_gemini_api_key: str = ""
    chat_gemini_model: str = ""
    chat_per_minute_limit: int = 20
    chat_daily_limit: int = 500
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[4] / ".env", extra="ignore"
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def use_psycopg3_driver(cls, value: str) -> str:
        """Normalize provider URLs for the installed Psycopg 3 SQLAlchemy driver."""
        if value.startswith("postgres://"):
            return value.replace("postgres://", "postgresql+psycopg://", 1)
        if value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+psycopg://", 1)
        return value

    def allowed_frontend_origins(self) -> list[str]:
        """Return a deduplicated exact-origin allowlist; wildcards are never accepted."""
        values = [self.frontend_origin, *self.frontend_origins.split(",")]
        return list(dict.fromkeys(value.strip().rstrip("/") for value in values if value.strip()))


@lru_cache
def settings() -> Settings:
    return Settings()
