from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings, get_settings
from app.core.security import decode_token
from app.core.tokens import RefreshTokenStore
from app.db.session import raw_session, session_scope

bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    email: str
    base_currency: str


async def get_raw_session() -> AsyncIterator[AsyncSession]:
    async with raw_session() as session:
        yield session


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
    session: AsyncSession = Depends(get_raw_session),
    settings: Settings = Depends(get_settings),
) -> CurrentUser:
    user_id: UUID | None = None
    email: str | None = None
    if credentials is not None:
        try:
            user_id = decode_token(credentials.credentials, "access", settings).user_id
        except ValueError as exc:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    elif settings.demo_auth_bypass and settings.environment != "production":
        email = settings.demo_user_email
    else:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required"
        )

    if user_id is not None:
        result = await session.execute(
            text("SELECT id, email::text, base_currency::text FROM users WHERE id = :id"),
            {"id": user_id},
        )
    else:
        result = await session.execute(
            text("SELECT id, email::text, base_currency::text FROM users WHERE email = :email"),
            {"email": email},
        )
    row = result.mappings().one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unknown user")
    return CurrentUser(id=row["id"], email=row["email"], base_currency=row["base_currency"])


async def get_session(user: CurrentUser = Depends(get_current_user)) -> AsyncIterator[AsyncSession]:
    async with session_scope(user.id) as session:
        yield session


def get_token_store(request: Request) -> RefreshTokenStore:
    return request.app.state.refresh_tokens
