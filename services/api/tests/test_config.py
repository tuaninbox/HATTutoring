import pytest
from pydantic import SecretStr, ValidationError

from app.config import Settings


def test_production_requires_unique_secret_secure_cookies_and_trusted_proxy() -> None:
    with pytest.raises(ValidationError):
        Settings(app_env="production")

    settings = Settings(
        app_env="production",
        app_secret_key=SecretStr("a-unique-production-secret-with-at-least-32-chars"),
        public_origin="https://tutor.example",
        cookie_secure=True,
        trust_proxy_client_ip=True,
    )
    assert settings.public_origin == "https://tutor.example"
