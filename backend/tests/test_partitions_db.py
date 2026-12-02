"""The monthly tick-retention job against a real database (synthetic data)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.workers.jobs import tick_retention_job
from tests.history_support import make_instrument

pytestmark = pytest.mark.integration


async def old_month_with_ticks(sessions, month: str, instrument_id) -> None:
    async with sessions.raw() as session:
        await session.execute(
            text("SELECT ensure_price_snapshot_partitions(CAST(:m AS date), CAST(:m AS date))"),
            {"m": month},
        )
        await session.execute(text(
            "INSERT INTO price_snapshots(instrument_id, ts, price, currency, source, staleness)"
            " VALUES (:i, CAST(:m AS date) + time '10:00', 50, 'INR', 'YFINANCE', 'DELAYED')"),
            {"i": instrument_id, "m": month})


async def test_retention_drops_a_covered_month_and_reports_one_it_keeps(sessions):
    covered = await make_instrument(sessions, uid="INTERNAL:SYN-TR1", symbol="TR1.NS")
    bare = await make_instrument(sessions, uid="INTERNAL:SYN-TR2", symbol="TR2.NS")
    await old_month_with_ticks(sessions, "2025-03-03", covered)
    await old_month_with_ticks(sessions, "2025-04-07", bare)
    async with sessions.raw() as session:
        await session.execute(text(
            "INSERT INTO price_daily(instrument_id, trade_date, close, currency, source, staleness)"
            " VALUES (:i, :d, :c, 'INR', 'YFINANCE', 'EOD')"),
            {"i": covered, "d": date(2025, 3, 3), "c": Decimal("50.5")})

    dropped = await tick_retention_job(sessions)

    async with sessions.raw() as session:
        exists = {
            name: (await session.execute(
                text("SELECT to_regclass(:n) IS NOT NULL"), {"n": name})).scalar_one()
            for name in ("price_snapshots_2025_03", "price_snapshots_2025_04")
        }
        run = (await session.execute(text(
            "SELECT status::text AS status, rows_upserted, warnings FROM ingest_runs"
            " WHERE job = 'tick-retention'"))).one()
    assert exists == {"price_snapshots_2025_03": False, "price_snapshots_2025_04": True}
    assert dropped >= 1 and run.rows_upserted == dropped and run.status == "OK"
    assert any("price_snapshots_2025_04" in w and "INTERNAL:SYN-TR2" in w for w in run.warnings)
