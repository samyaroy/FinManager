from uuid import uuid4

import pyotp
import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.security import (
    decode_token,
    hash_password,
    issue_access_token,
    issue_refresh_token,
    verify_password,
    verify_totp,
)
from app.core.tokens import MemoryRefreshTokenStore


def settings() -> Settings:
    return Settings(_env_file=None, environment="test", jwt_secret="x" * 64)


def test_password_and_access_token_round_trip() -> None:
    encoded = hash_password("correct horse battery staple")
    assert verify_password("correct horse battery staple", encoded)
    assert not verify_password("wrong", encoded)
    user_id = uuid4()
    token = issue_access_token(user_id, settings())
    assert decode_token(token, "access", settings()).user_id == user_id


async def test_refresh_rotation_rejects_replay() -> None:
    store = MemoryRefreshTokenStore()
    token, first = issue_refresh_token(uuid4(), settings())
    assert token
    assert first.family
    await store.create(first.family, first.jti, 60)
    _, second = issue_refresh_token(first.user_id, settings(), family=first.family)
    assert await store.rotate(first.family, first.jti, second.jti, 60)
    assert not await store.rotate(first.family, first.jti, "replay", 60)


def test_totp_verification() -> None:
    secret = pyotp.random_base32()
    assert verify_totp(secret, pyotp.TOTP(secret).now())
    assert not verify_totp(secret, "000000")


def test_production_rejects_demo_bypass() -> None:
    with pytest.raises(ValidationError):
        Settings(
            _env_file=None,
            environment="production",
            demo_auth_bypass=True,
            jwt_secret="j" * 64,
            pgcrypto_key="p" * 64,
            refresh_cookie_secure=True,
        )
