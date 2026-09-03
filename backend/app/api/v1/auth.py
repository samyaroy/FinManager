from __future__ import annotations

from datetime import datetime

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.deps import get_raw_session, get_token_store
from app.core.security import (
    decode_token,
    issue_access_token,
    issue_refresh_token,
    verify_password,
    verify_totp,
)
from app.core.tokens import RefreshTokenStore
from app.schemas.api import AccessTokenDTO, LoginInput

router = APIRouter()
COOKIE = "supermoney_refresh"


def _set_refresh_cookie(response: Response, token: str, settings: Settings) -> None:
    response.set_cookie(
        COOKIE,
        token,
        max_age=settings.refresh_token_days * 86400,
        httponly=True,
        secure=settings.refresh_cookie_secure,
        samesite="strict",
        path="/v1/auth",
    )


@router.post("/login", response_model=AccessTokenDTO)
async def login(
    payload: LoginInput,
    response: Response,
    session: AsyncSession = Depends(get_raw_session),
    store: RefreshTokenStore = Depends(get_token_store),
    settings: Settings = Depends(get_settings),
) -> AccessTokenDTO:
    await session.execute(
        text("SELECT set_config('app.enc_key', :key, true)"),
        {"key": settings.pgcrypto_key},
    )
    result = await session.execute(
        text(
            "SELECT id, password_hash, "
            "CASE WHEN totp_secret_ct IS NULL THEN NULL ELSE sm_decrypt(totp_secret_ct) END AS totp "
            "FROM users WHERE email = :email"
        ),
        {"email": payload.email},
    )
    row = result.mappings().one_or_none()
    if row is None or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")
    if row["totp"] is not None and not verify_totp(row["totp"], payload.totp_code):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid TOTP code")

    refresh, claims = issue_refresh_token(row["id"], settings)
    assert claims.family is not None
    ttl = max(1, int((claims.expires_at - datetime.now(claims.expires_at.tzinfo)).total_seconds()))
    await store.create(claims.family, claims.jti, ttl)
    _set_refresh_cookie(response, refresh, settings)
    return AccessTokenDTO(access_token=issue_access_token(row["id"], settings))


@router.post("/refresh", response_model=AccessTokenDTO)
async def refresh(
    response: Response,
    refresh_cookie: str | None = Cookie(default=None, alias=COOKIE),
    store: RefreshTokenStore = Depends(get_token_store),
    settings: Settings = Depends(get_settings),
) -> AccessTokenDTO:
    if not refresh_cookie:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token missing"
        )
    try:
        old = decode_token(refresh_cookie, "refresh", settings)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    assert old.family is not None
    new_token, new = issue_refresh_token(old.user_id, settings, family=old.family)
    ttl = max(1, int((new.expires_at - datetime.now(new.expires_at.tzinfo)).total_seconds()))
    if not await store.rotate(old.family, old.jti, new.jti, ttl):
        await store.revoke(old.family)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Refresh token replayed"
        )
    _set_refresh_cookie(response, new_token, settings)
    return AccessTokenDTO(access_token=issue_access_token(old.user_id, settings))


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def logout(
    response: Response,
    refresh_cookie: str | None = Cookie(default=None, alias=COOKIE),
    store: RefreshTokenStore = Depends(get_token_store),
    settings: Settings = Depends(get_settings),
) -> None:
    if refresh_cookie:
        try:
            claims = decode_token(refresh_cookie, "refresh", settings)
            if claims.family:
                await store.revoke(claims.family)
        except ValueError:
            pass
    response.delete_cookie(COOKIE, path="/v1/auth")
