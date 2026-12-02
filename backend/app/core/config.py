from __future__ import annotations

from decimal import Decimal
from functools import lru_cache
from typing import Literal

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_name: str = "Super Money API"
    environment: Literal["local", "test", "production"] = "local"
    # APP_DEBUG avoids colliding with shell/tooling DEBUG variables whose value
    # is often a word such as "release" rather than a boolean.
    debug: bool = Field(default=False, validation_alias="APP_DEBUG")
    api_prefix: str = "/v1"

    database_url: str = "postgresql+psycopg://supermoney_app:localapp@localhost:5432/supermoney"
    redis_url: str = "redis://localhost:6379/0"
    pgcrypto_key: str = "local-development-encryption-key-change-me"
    jwt_secret: str = "local-development-jwt-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = Field(default=15, ge=1, le=1440)
    refresh_token_days: int = Field(default=30, ge=1, le=365)
    refresh_cookie_secure: bool = False

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    base_currency: Literal["INR", "USD", "AED"] = "INR"
    market_tz: str = "Asia/Kolkata"
    coingecko_demo_key: str | None = None
    # ECB publishes no AED rate. The dirham has been pegged to the dollar at
    # 3.6725 since 1997, so AED→INR is derived as USD→INR ÷ this peg.
    aed_usd_peg: Decimal = Decimal("3.6725")
    # Intraday ticks older than this are dropped, a month at a time, once
    # price_daily covers them (migration 012). At least 7.
    tick_retention_days: int = 60
    scheduler_enabled: bool = False

    demo_auth_bypass: bool = False
    demo_user_email: str = "demo@supermoney.local"

    @property
    def cors_origin_list(self) -> list[str]:
        return [value.strip() for value in self.cors_origins.split(",") if value.strip()]

    @model_validator(mode="after")
    def production_secrets_are_explicit(self) -> "Settings":
        if self.environment == "production":
            if self.demo_auth_bypass:
                raise ValueError("DEMO_AUTH_BYPASS cannot be enabled in production")
            if self.jwt_secret.startswith("local-development") or len(self.jwt_secret) < 32:
                raise ValueError("JWT_SECRET must be an explicit 32+ character production secret")
            if self.pgcrypto_key.startswith("local-development") or len(self.pgcrypto_key) < 32:
                raise ValueError("PGCRYPTO_KEY must be an explicit 32+ character production secret")
            if not self.refresh_cookie_secure:
                raise ValueError("REFRESH_COOKIE_SECURE must be true in production")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()
