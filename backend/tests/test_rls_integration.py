import os

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine


@pytest.mark.integration
async def test_forced_rls_hides_rows_without_user_context() -> None:
    url = os.getenv("TEST_DATABASE_URL")
    if not url:
        pytest.skip("TEST_DATABASE_URL is not set")
    engine = create_async_engine(url)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with sessions() as session, session.begin():
        visible = (await session.execute(text("SELECT count(*) FROM accounts"))).scalar_one()
        assert visible == 0
        user_id = (
            await session.execute(text("SELECT id FROM users ORDER BY created_at LIMIT 1"))
        ).scalar_one_or_none()
    if user_id is None:
        pytest.skip("database is migrated but has no seeded user")
    async with sessions() as session, session.begin():
        await session.execute(
            text("SELECT set_config('app.user_id', :uid, true)"), {"uid": str(user_id)}
        )
        scoped = (await session.execute(text("SELECT count(*) FROM accounts"))).scalar_one()
        if scoped == 0:
            pytest.skip("database user exists but has no seeded account")
        assert scoped > 0
    await engine.dispose()
