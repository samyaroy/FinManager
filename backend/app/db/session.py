from __future__ import annotations

from collections.abc import AsyncIterator, Callable
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.core.config import get_settings

settings = get_settings()
engine = create_async_engine(settings.database_url, pool_pre_ping=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


@asynccontextmanager
async def raw_session() -> AsyncIterator[AsyncSession]:
    async with SessionLocal() as session:
        async with session.begin():
            yield session


@asynccontextmanager
async def session_scope(user_id: UUID) -> AsyncIterator[AsyncSession]:
    """Open a transaction with forced-RLS and encryption context applied."""
    async with SessionLocal() as session:
        async with session.begin():
            await session.execute(
                text(
                    "SELECT set_config('app.user_id', :uid, true), "
                    "set_config('app.enc_key', :key, true)"
                ),
                {"uid": str(user_id), "key": settings.pgcrypto_key},
            )
            yield session


async def dispose_engine() -> None:
    await engine.dispose()


SessionFactory = Callable[[], AbstractAsyncContextManager[AsyncSession]]
ScopedSessionFactory = Callable[[UUID], AbstractAsyncContextManager[AsyncSession]]


@dataclass(frozen=True)
class Sessions:
    """The two ways a background job opens a transaction.

    `raw` sees only tables without RLS (market data, the run log); `scoped`
    applies one user's RLS and encryption context. Jobs take this rather than
    importing the module-level engine, so tests can point them elsewhere.
    """

    raw: SessionFactory
    scoped: ScopedSessionFactory


def sessions_for(maker: async_sessionmaker[AsyncSession], enc_key: str) -> Sessions:
    @asynccontextmanager
    async def raw() -> AsyncIterator[AsyncSession]:
        async with maker() as session:
            async with session.begin():
                yield session

    @asynccontextmanager
    async def scoped(user_id: UUID) -> AsyncIterator[AsyncSession]:
        async with maker() as session:
            async with session.begin():
                await session.execute(
                    text(
                        "SELECT set_config('app.user_id', :uid, true), "
                        "set_config('app.enc_key', :key, true)"
                    ),
                    {"uid": str(user_id), "key": enc_key},
                )
                yield session

    return Sessions(raw=raw, scoped=scoped)


def app_sessions() -> Sessions:
    return Sessions(raw=raw_session, scoped=session_scope)
