from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    app_env: str = "development"
    ml_internal_token: str = ""
    # Local folders holding safetensors weights for the optional forensic models.
    face_swap_model_path: str = ""
    ai_image_model_path: str = ""
    voice_clone_model_path: str = ""
    # Exact label that means fake/AI-made, for models whose labels are not self-describing.
    face_swap_suspect_label: str = ""
    ai_image_suspect_label: str = ""
    voice_clone_suspect_label: str = ""
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[3] / ".env", extra="ignore"
    )


@lru_cache
def settings() -> Settings:
    return Settings()
