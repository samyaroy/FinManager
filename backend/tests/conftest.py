"""Shared fixtures. Integration tests need a PostgreSQL server; nothing needs the network.

Set TEST_DATABASE_ADMIN_URL to a role that may create databases, e.g.

    TEST_DATABASE_ADMIN_URL=postgresql+psycopg://supermoney:localdev@localhost:5432/postgres

The session migrates one template database to head; each integration test then
gets its own copy of it (CREATE DATABASE … TEMPLATE, a file copy), because the
price-history jobs deliberately look at every user's holdings and would
otherwise see each other's data. Without the variable those tests are skipped.
"""

from __future__ import annotations

import os
import subprocess
import sys
import uuid
from collections.abc import AsyncIterator, Iterator
from pathlib import Path

import psycopg
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.db.session import Sessions, sessions_for

BACKEND = Path(__file__).resolve().parent.parent
ADMIN_URL = os.getenv("TEST_DATABASE_ADMIN_URL")


def _libpq(url: str) -> str:
    return url.replace("postgresql+psycopg://", "postgresql://", 1)


def _with_db(url: str, name: str) -> str:
    return url.rsplit("/", 1)[0] + "/" + name


def _admin(sql: str) -> None:
    assert ADMIN_URL is not None
    with psycopg.connect(_libpq(ADMIN_URL), autocommit=True) as conn:
        conn.execute(sql)


@pytest.fixture(scope="session")
def template_db() -> Iterator[str]:
    if not ADMIN_URL:
        pytest.skip("TEST_DATABASE_ADMIN_URL is not set")
    name = f"supermoney_tpl_{uuid.uuid4().hex[:10]}"
    _admin(f'CREATE DATABASE "{name}"')
    url = _with_db(ADMIN_URL, name)
    try:
        subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=BACKEND,
            env={**os.environ, "DATABASE_URL": url},
            check=True,
            capture_output=True,
        )
        yield name
    finally:
        _admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.fixture
def db_url(template_db: str) -> Iterator[str]:
    assert ADMIN_URL is not None
    name = f"supermoney_t_{uuid.uuid4().hex[:10]}"
    _admin(f'CREATE DATABASE "{name}" TEMPLATE "{template_db}"')
    try:
        yield _with_db(ADMIN_URL, name)
    finally:
        _admin(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


@pytest.fixture
async def sessions(db_url: str) -> AsyncIterator[Sessions]:
    engine = create_async_engine(db_url, poolclass=NullPool)
    try:
        yield sessions_for(async_sessionmaker(engine, expire_on_commit=False), "test-key")
    finally:
        await engine.dispose()
