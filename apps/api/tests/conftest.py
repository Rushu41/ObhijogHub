import base64
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker
from sqlalchemy.pool import StaticPool

import app.models  # noqa: F401
from app.core.config import settings
from app.db.base import Base
from app.db.session import get_db
from app.main import app as fastapi_app


@pytest.fixture
def db(monkeypatch) -> Iterator[Session]:
    monkeypatch.setenv("IDENTITY_KEY_BASE64", base64.b64encode(b"i" * 32).decode())
    monkeypatch.setenv("EVIDENCE_KEY_BASE64", base64.b64encode(b"e" * 32).decode())
    monkeypatch.setenv("PHONE_HMAC_KEY_BASE64", base64.b64encode(b"h" * 32).decode())
    monkeypatch.setenv("EXPOSURE_KEY_BASE64", base64.b64encode(b"x" * 32).decode())
    monkeypatch.setenv("EXPOSURE_HMAC_KEY_BASE64", base64.b64encode(b"y" * 32).decode())
    monkeypatch.setenv("DEV_OTP_ENABLED", "true")
    monkeypatch.setenv("REQUIRE_CITIZEN_LOGIN", "false")
    settings.cache_clear()
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    with Session(engine, expire_on_commit=False) as session:
        yield session
    settings.cache_clear()
    engine.dispose()


@pytest.fixture
def http_client(monkeypatch):
    monkeypatch.setenv("IDENTITY_KEY_BASE64", base64.b64encode(b"i" * 32).decode())
    monkeypatch.setenv("EVIDENCE_KEY_BASE64", base64.b64encode(b"e" * 32).decode())
    monkeypatch.setenv("PHONE_HMAC_KEY_BASE64", base64.b64encode(b"h" * 32).decode())
    monkeypatch.setenv("EXPOSURE_KEY_BASE64", base64.b64encode(b"x" * 32).decode())
    monkeypatch.setenv("EXPOSURE_HMAC_KEY_BASE64", base64.b64encode(b"y" * 32).decode())
    monkeypatch.setenv("DEV_OTP_ENABLED", "true")
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("REQUIRE_CITIZEN_LOGIN", "false")
    settings.cache_clear()
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine, expire_on_commit=False)

    def override_db():
        with sessions() as db:
            yield db

    fastapi_app.dependency_overrides[get_db] = override_db
    with TestClient(fastapi_app) as client:
        yield client, sessions
    fastapi_app.dependency_overrides.clear()
    settings.cache_clear()
    engine.dispose()
