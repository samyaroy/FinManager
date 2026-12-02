"""The §4.8 reads against a real database: prices, holding values, the
category trend, analytics with flows, and the run log. Synthetic data only."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.services import history
from app.services.history import BadRequest, NotFound
from app.services.price_history import catch_up_market
from app.services.snapshots import rebuild_networth_snapshots
from tests.history_support import (
    ScriptedHistory,
    at_ist,
    make_instrument,
    make_user,
    sources,
    trade,
)

pytestmark = pytest.mark.integration

MON, TUE, WED, THU, FRI, SAT = (date(2026, 11, d) for d in (2, 3, 4, 5, 6, 7))
FOUR = Decimal("0.0001")


async def closes(sessions, instrument_id, rows: dict[date, str]) -> None:
    async with sessions.raw() as session:
        for day, close in rows.items():
            await session.execute(text(
                "INSERT INTO price_daily(instrument_id, trade_date, close, currency, source,"
                " staleness) VALUES (:i, :d, :c, 'INR', 'YFINANCE', 'EOD')"),
                {"i": instrument_id, "d": day, "c": Decimal(close)})


async def portfolio_with_a_sale(sessions):
    """10 units bought Monday for 1000; 5 sold Wednesday for 520.

    Monday 1010 → +1 %; Tuesday 1030 → 1030/1010 − 1; Wednesday 5 × 104 = 520
    and 520 left → (520 + 520)/1030 − 1. TWRR = 1040/1000 − 1 = 4 % exactly.
    """
    portfolio = await make_user(sessions)
    alpha = await make_instrument(sessions, uid="INTERNAL:SYN-HA", symbol="HA.NS")
    await make_instrument(
        sessions, uid="INTERNAL:SYN-DXB", currency="AED", exchange="DFM", country="AE",
        provider=None,
    )
    await trade(sessions, portfolio, "INTERNAL:SYN-HA", MON, "10", "1000")
    await trade(sessions, portfolio, "INTERNAL:SYN-HA", WED, "5", "520", kind="sell")
    await closes(sessions, alpha, {MON: "101", TUE: "103", WED: "104", THU: "104"})
    return portfolio, alpha


async def test_prices_are_the_stored_closes_only(sessions):
    _portfolio, _alpha = await portfolio_with_a_sale(sessions)
    async with sessions.raw() as session:
        rows = await history.instrument_prices(session, "INTERNAL:SYN-HA", TUE, SAT)
        with pytest.raises(NotFound):
            await history.instrument_prices(session, "INTERNAL:NOPE", None, None)
        with pytest.raises(BadRequest):
            await history.instrument_prices(session, "INTERNAL:SYN-HA", SAT, TUE)
    assert [r.date for r in rows] == [TUE, WED, THU]  # no weekend rows, no fill
    assert rows[0].model_dump(mode="json", by_alias=True) == {
        "date": "2026-11-03", "close": "103.000000", "adjClose": None, "currency": "INR",
        "source": "YFINANCE", "staleness": "EOD",
    }


async def test_holding_value_carries_the_close_and_flags_nothing_missing(sessions):
    portfolio, _alpha = await portfolio_with_a_sale(sessions)
    async with sessions.scoped(portfolio.user_id) as session:
        rows = await history.holding_values(session, portfolio.user_id, "INTERNAL:SYN-HA", MON, SAT)
    by_day = {r.date: r for r in rows}
    assert by_day[TUE].value_inr == Decimal("1030.000000")
    assert by_day[SAT].quantity == Decimal("5") and by_day[SAT].close_date == THU
    assert by_day[SAT].value_inr == Decimal("520.000000")
    assert not any(r.missing_price for r in rows)
    dumped = by_day[SAT].model_dump(mode="json", by_alias=True)
    assert dumped["valueInr"] == "520.000000" and dumped["missingPrice"] is False


async def test_analytics_take_the_sale_out_of_the_return(sessions):
    portfolio, _alpha = await portfolio_with_a_sale(sessions)
    async with sessions.scoped(portfolio.user_id) as session:
        series = await history.analytics_series(
            session, portfolio.user_id, "instrument", "INTERNAL:SYN-HA", MON, THU
        )
    returns = {p.date: p.daily_return for p in series.points}
    assert returns[MON].quantize(FOUR) == Decimal("0.0100")
    assert returns[TUE].quantize(FOUR) == Decimal("0.0198")      # 1030 / 1010 − 1
    assert returns[WED].quantize(FOUR) == Decimal("0.0097")      # (520 + 520) / 1030 − 1
    assert returns[THU] == 0
    assert series.twrr.quantize(FOUR) == Decimal("0.0400")
    assert series.max_drawdown == 0
    flows = {p.date: p.net_flow.amount for p in series.points}
    assert flows[MON] == Decimal("1000") and flows[WED] == Decimal("-520")
    dumped = series.model_dump(mode="json", by_alias=True)
    assert dumped["twrr"] == "0.0400000000" and dumped["volatility30d"] is None


async def test_total_scope_leaves_out_what_is_never_priced(sessions):
    portfolio, _alpha = await portfolio_with_a_sale(sessions)
    await trade(sessions, portfolio, "INTERNAL:SYN-DXB", TUE, "3", "300")
    async with sessions.scoped(portfolio.user_id) as session:
        total = await history.analytics_series(session, portfolio.user_id, "total", None, MON, THU)
        category = await history.analytics_series(
            session, portfolio.user_id, "category", "equity-indian", MON, THU
        )
        with pytest.raises(BadRequest):
            await history.analytics_series(
                session, portfolio.user_id, "category", "savings", MON, THU
            )
    assert any("INTERNAL:SYN-DXB" in w and "left out" in w for w in total.warnings)
    assert total.twrr == category.twrr  # the Dubai holding is the only difference


async def test_category_trend_splits_the_snapshot_lines(sessions):
    portfolio, _alpha = await portfolio_with_a_sale(sessions)
    await rebuild_networth_snapshots(sessions, portfolio.user_id, MON, THU)
    async with sessions.scoped(portfolio.user_id) as session:
        points = await history.category_trend(session, TUE, WED)
    assert [p.date for p in points] == [TUE, WED]
    (line,) = points[0].categories
    assert (line.key, line.label, line.value.amount) == (
        "equity-indian", "Indian stocks", Decimal("1030.000000")
    )


async def test_the_run_log_reads_newest_first_with_its_dates(sessions):
    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-RL", symbol="RL.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-RL", WED, "1", "100")
    yahoo = ScriptedHistory({})  # every symbol missing
    await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=at_ist(FRI, 19))
    async with sessions.raw() as session:
        (run,) = await history.ingest_runs(session, 10, "eod-in")
    assert run.status == "PARTIAL" and run.symbols_missing == ["INTERNAL:SYN-RL"]
    assert (run.first_date, run.last_date) == (date(2026, 10, 30), FRI)
