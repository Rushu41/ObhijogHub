from functools import lru_cache
from pathlib import Path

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
    police_pilot_enabled: bool = False
    evidence_storage_dir: str = "storage/evidence"
    identity_document_storage_dir: str = "storage/identity-documents"
    identity_document_storage_mode: str = "file"
    tesseract_cmd: str = ""
    require_citizen_login: bool = True
    ml_service_url: str = ""
    ml_internal_token: str = ""
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[4] / ".env", extra="ignore"
    )


@lru_cache
def settings() -> Settings:
    return Settings()
