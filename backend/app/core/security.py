from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import jwt
import pyotp
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

from app.core.config import Settings

password_hasher = PasswordHasher()


@dataclass(frozen=True)
class TokenClaims:
    user_id: UUID
    token_type: str
    jti: str
    family: str | None
    expires_at: datetime


def hash_password(password: str) -> str:
    return password_hasher.hash(password)


def verify_password(password: str, encoded: str) -> bool:
    try:
        return password_hasher.verify(encoded, password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def verify_totp(secret: str, code: str | None) -> bool:
    return bool(code) and pyotp.TOTP(secret).verify(code, valid_window=1)


def _issue_token(
    user_id: UUID,
    token_type: str,
    lifetime: timedelta,
    settings: Settings,
    *,
    family: str | None = None,
) -> tuple[str, TokenClaims]:
    now = datetime.now(UTC)
    claims = TokenClaims(
        user_id=user_id,
        token_type=token_type,
        jti=str(uuid4()),
        family=family,
        expires_at=now + lifetime,
    )
    payload = {
        "sub": str(user_id),
        "typ": token_type,
        "jti": claims.jti,
        "fam": family,
        "iat": now,
        "exp": claims.expires_at,
    }
    return jwt.encode(payload, settings.jwt_secret, algorithm=settings.jwt_algorithm), claims


def issue_access_token(user_id: UUID, settings: Settings) -> str:
    token, _ = _issue_token(
        user_id,
        "access",
        timedelta(minutes=settings.access_token_minutes),
        settings,
    )
    return token


def issue_refresh_token(
    user_id: UUID, settings: Settings, *, family: str | None = None
) -> tuple[str, TokenClaims]:
    return _issue_token(
        user_id,
        "refresh",
        timedelta(days=settings.refresh_token_days),
        settings,
        family=family or str(uuid4()),
    )


def decode_token(token: str, expected_type: str, settings: Settings) -> TokenClaims:
    try:
        payload = jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
        token_type = str(payload["typ"])
        if token_type != expected_type:
            raise ValueError("wrong token type")
        return TokenClaims(
            user_id=UUID(str(payload["sub"])),
            token_type=token_type,
            jti=str(payload["jti"]),
            family=str(payload["fam"]) if payload.get("fam") else None,
            expires_at=datetime.fromtimestamp(payload["exp"], tz=UTC),
        )
    except (jwt.PyJWTError, KeyError, TypeError, ValueError) as exc:
        raise ValueError("invalid or expired token") from exc
