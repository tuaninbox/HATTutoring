from functools import lru_cache
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    app_env: str = "development"
    app_secret_key: SecretStr = SecretStr("local-development-key-change-before-deploy-32")
    database_url: str = "postgresql+psycopg://ai_tutor:ai_tutor@localhost:5432/ai_tutor"
    openai_api_key: SecretStr | None = None
    openai_model: str = "gpt-6.3-astra"
    openai_timeout_seconds: int = Field(default=60, ge=10, le=180)
    public_origin: str = "http://localhost:3000"
    cookie_secure: bool = True
    trust_proxy_client_ip: bool = False
    archive_retention_days: int = Field(default=30, ge=1, le=3650)
    session_idle_timeout_seconds: int = Field(default=1800, ge=60)
    session_absolute_timeout_seconds: int = Field(default=43200, ge=300)
    preauth_timeout_seconds: int = Field(default=300, ge=30, le=900)
    login_failure_limit: int = Field(default=10, ge=1)
    login_failure_window_seconds: int = Field(default=900, ge=60)
    login_block_seconds: int = Field(default=900, ge=60)
    ip_login_failure_limit: int = Field(default=30, ge=1)

    @field_validator("public_origin")
    @classmethod
    def validate_public_origin(cls, value: str) -> str:
        origins = [origin.strip() for origin in value.split(",") if origin.strip()]
        normalized = [cls._normalize_origin(origin, "PUBLIC_ORIGIN") for origin in origins]
        if not normalized:
            raise ValueError("PUBLIC_ORIGIN must include at least one HTTP or HTTPS origin")
        if len(set(normalized)) != len(normalized):
            raise ValueError("PUBLIC_ORIGIN must not contain duplicate origins")
        return ",".join(normalized)

    @staticmethod
    def _normalize_origin(value: str, setting_name: str) -> str:
        parsed = urlsplit(value)
        valid_scheme = parsed.scheme in {"http", "https"}
        if (
            not valid_scheme
            or not parsed.netloc
            or parsed.path not in ("", "/")
            or parsed.query
            or parsed.fragment
            or parsed.username
            or parsed.password
        ):
            raise ValueError(f"{setting_name} entries must be HTTP or HTTPS origins")
        return f"{parsed.scheme}://{parsed.netloc}"

    @property
    def allowed_public_origins(self) -> tuple[str, ...]:
        return tuple(self.public_origin.split(","))

    @model_validator(mode="after")
    def validate_production_settings(self) -> "Settings":
        if self.app_env.casefold() == "production":
            secret = self.app_secret_key.get_secret_value()
            if (
                len(secret) < 32
                or secret == "local-development-key-change-before-deploy-32"
                or "replace-with" in secret.casefold()
            ):
                raise ValueError("Set a unique APP_SECRET_KEY of at least 32 characters in production")
            if (
                not self.cookie_secure
                or any(not origin.startswith("https://") for origin in self.allowed_public_origins)
                or not self.trust_proxy_client_ip
            ):
                raise ValueError(
                    "Production requires secure cookies, HTTPS, and trusted proxy client IPs"
                )
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
