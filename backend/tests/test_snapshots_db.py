"""Value on a date, the snapshot materialiser, and rebuild == nightly."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.services.snapshots import (
    compute_snapshot,
    rebuild_networth_snapshots,
    snapshot_rebuild_from,
)
from app.workers import jobs
from tests.history_support import add_fx, make_instrument, make_user, trade

pytestmark = pytest.mark.integration

WED, THU, FRI, SAT, SUN, MON = (date(2026, 11, d) for d in (4, 5, 6, 7, 8, 9))


async def seed_closes(sessions, instrument_id, closes: dict[date, str], currency: str) -> None:
    async with sessions.raw() as session:
        for day, close in closes.items():
            await session.execute(text(
                "INSERT INTO price_daily(instrument_id, trade_date, close, currency, source,"
                " staleness) VALUES (:i, :d, :c, CAST(:ccy AS ccy), 'YFINANCE', 'EOD')"),
                {"i": instrument_id, "d": day, "c": Decimal(close), "ccy": currency})


async def us_portfolio(sessions):
    """10 units of a synthetic US stock at $100, and an Indian one with no closes."""
    portfolio = await make_user(sessions)
    us = await make_instrument(
        sessions, uid="INTERNAL:SYN-USCO", currency="USD", exchange="NASDAQ", country="US",
        symbol="USCO",
    )
    await make_instrument(sessions, uid="INTERNAL:SYN-NOPRICE", symbol="NOPRICE.NS")
    for day, rate in [(WED, "88.00"), (THU, "88.10"), (FRI, "88.20"), (MON, "88.30")]:
        await add_fx(sessions, "USD", day, rate)
    await trade(sessions, portfolio, "INTERNAL:SYN-USCO", WED, "10", "1000")
    await trade(sessions, portfolio, "INTERNAL:SYN-NOPRICE", THU, "5", "1000")
    await seed_closes(
        sessions, us, {WED: "101.50", THU: "103.00", FRI: "102.25", MON: "104.00"}, "USD"
    )
    return portfolio, us


async def test_value_on_a_date_matches_a_hand_computation(sessions):
    portfolio, us = await us_portfolio(sessions)
    async with sessions.scoped(portfolio.user_id) as session:
        rows = (await session.execute(text(
            "SELECT on_date, value_inr, cost_basis_inr, close_date, missing_price, stale_price "
            "FROM holding_value_daily(:u, :f, :t) WHERE instrument_id = :i ORDER BY on_date"),
            {"u": portfolio.user_id, "f": WED, "t": MON, "i": us})).all()
        missing = (await session.execute(text(
            "SELECT h.value_inr, h.missing_price, h.cost_basis_inr "
            "FROM holding_value_daily(:u, :d, :d) h JOIN instruments i ON i.id = h.instrument_id "
            "WHERE i.uid = 'INTERNAL:SYN-NOPRICE'"), {"u": portfolio.user_id, "d": SAT})).one()

    # quantity × close (carried over the weekend) × that day's USD→INR (carried back).
    expected = {
        WED: (Decimal("89320.00"), WED),     # 10 × 101.50 × 88.00
        THU: (Decimal("90743.00"), THU),     # 10 × 103.00 × 88.10
        FRI: (Decimal("90184.50"), FRI),     # 10 × 102.25 × 88.20
        SAT: (Decimal("90184.50"), FRI),     # Friday's close and Friday's rate
        SUN: (Decimal("90184.50"), FRI),
        MON: (Decimal("91832.00"), MON),     # 10 × 104.00 × 88.30
    }
    assert {r.on_date: (r.value_inr, r.close_date) for r in rows} == expected
    assert all(r.cost_basis_inr == Decimal("88000.000000") for r in rows)  # 10 × 100 × 88.00
    assert not any(r.missing_price or r.stale_price for r in rows)
    # No close at all: flagged and NULL, never 0.
    assert missing.value_inr is None and missing.missing_price is True
    assert missing.cost_basis_inr == Decimal("1000.000000")


async def test_snapshot_values_a_missing_price_at_cost_not_zero(sessions):
    portfolio, _us = await us_portfolio(sessions)
    async with sessions.scoped(portfolio.user_id) as session:
        day = await compute_snapshot(session, portfolio.user_id, SAT)
    assert day.lines["EQUITY_US"] == (Decimal("90184.500000"), Decimal("88000.000000"))
    assert day.lines["EQUITY_IN"] == (Decimal("1000.000000"), Decimal("1000.000000"))
    assert day.investable == Decimal("91184.500000")
    assert any("SYN-NOPRICE" in w and "valued at cost" in w for w in day.warnings)


async def test_rebuild_equals_the_nightly_path(sessions, monkeypatch):
    portfolio, _us = await us_portfolio(sessions)
    async with sessions.scoped(portfolio.user_id) as session:
        account = (await session.execute(text("SELECT id FROM accounts LIMIT 1"))).scalar_one()
        for day, balance in [(WED, "5000"), (SAT, "7500")]:
            await session.execute(text(
                "INSERT INTO account_snapshots(account_id, as_of, balance, currency)"
                " VALUES (:a, :d, :b, 'INR')"), {"a": account, "d": day, "b": Decimal(balance)})
        await session.execute(text("UPDATE accounts SET kind='SAVINGS', depository=NULL"
                                   " WHERE id=:a"), {"a": account})

    nightly = {}
    for day in (WED, THU, FRI, SAT, SUN, MON):
        monkeypatch.setattr(jobs, "_yesterday", lambda day=day: day)
        await jobs.snapshot_networth_job(sessions)
        nightly[day] = await _snapshot(sessions, portfolio.user_id, day)

    result = await rebuild_networth_snapshots(sessions, portfolio.user_id, WED, MON)

    assert result.failed == {}
    for day in (WED, THU, FRI, SAT, SUN, MON):
        assert await _snapshot(sessions, portfolio.user_id, day) == nightly[day]
    # The balance is the latest recorded on or before each date.
    assert nightly[FRI][1]["SAVINGS"][0] == Decimal("5000.000000")
    assert nightly[SAT][1]["SAVINGS"][0] == Decimal("7500.000000")


async def _snapshot(sessions, user_id, day):
    async with sessions.scoped(user_id) as session:
        head = (await session.execute(text(
            "SELECT investable, physical, protection, liabilities, total FROM networth_snapshots"
            " WHERE user_id = :u AND as_of = :d"), {"u": user_id, "d": day})).one()
        lines = (await session.execute(text(
            "SELECT category::text, value, cost_basis FROM networth_snapshot_lines"
            " WHERE user_id = :u AND as_of = :d"), {"u": user_id, "d": day})).all()
    return tuple(head), {c: (v, cb) for c, v, cb in lines}


async def test_a_backdated_trade_marks_later_snapshots_stale(sessions):
    portfolio, _us = await us_portfolio(sessions)
    await rebuild_networth_snapshots(sessions, portfolio.user_id, WED, MON)
    async with sessions.scoped(portfolio.user_id) as session:
        assert await snapshot_rebuild_from(session, portfolio.user_id, MON) is None

    await trade(sessions, portfolio, "INTERNAL:SYN-USCO", THU, "1", "100")

    async with sessions.scoped(portfolio.user_id) as session:
        assert await snapshot_rebuild_from(session, portfolio.user_id, MON) == THU


async def test_dates_before_the_first_trade_rebuild_cleanly(sessions):
    portfolio, _us = await us_portfolio(sessions)
    result = await rebuild_networth_snapshots(
        sessions, portfolio.user_id, WED - timedelta(days=2), MON
    )
    assert result.failed == {}
    assert result.written[0] == WED - timedelta(days=2)
    assert result.written[-1] == MON


async def test_a_date_with_no_fx_rate_is_reported_not_fatal(sessions):
    portfolio, _us = await us_portfolio(sessions)
    aed = await make_instrument(
        sessions, uid="INTERNAL:SYN-DXCO", currency="AED", exchange="DFM", country="AE",
        symbol="DXCO.AE",
    )
    await trade(sessions, portfolio, "INTERNAL:SYN-DXCO", FRI, "4", "40000")
    await seed_closes(sessions, aed, {FRI: "95.00", MON: "96.00"}, "AED")

    result = await rebuild_networth_snapshots(sessions, portfolio.user_id, WED, MON)

    # Before the AED holding exists every date values; after it, none can
    # (no AED→INR rate is stored yet), and each is reported, not zeroed.
    assert result.written == [WED, THU]
    assert sorted(result.failed) == [FRI, SAT, SUN, MON]
    assert all("SYN-DXCO" in reason for reason in result.failed.values())


async def test_l_and_t_reference_still_blends(sessions):
    """BACKEND.md §7: 3 at ₹3,640.63 and 10 at ₹3,395.53 → 13 at ₹3,452.0915."""
    portfolio = await make_user(sessions, label="Broker one")
    second = "Broker two"
    async with sessions.raw() as session:
        institution = uuid4()
        await session.execute(text(
            "INSERT INTO institutions(id, name, platform_kind) VALUES (:i, :n, 'DEMAT_BROKER')"),
            {"i": institution, "n": f"Institution {institution}"})
    async with sessions.scoped(portfolio.user_id) as session:
        await session.execute(text(
            "INSERT INTO accounts(user_id, institution_id, kind, label, currency, depository,"
            " holder, opened_on) VALUES (:u, :i, 'DEMAT', :l, 'INR', 'CDSL', 'FIRST',"
            " '2020-01-01')"), {"u": portfolio.user_id, "i": institution, "l": second})
    await make_instrument(sessions, uid="INTERNAL:SYN-LT", symbol="SYNLT.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-LT", date(2024, 3, 11), "3", "10921.89")
    portfolio.account_label = second
    await trade(sessions, portfolio, "INTERNAL:SYN-LT", date(2025, 9, 12), "10", "33955.30")

    async with sessions.scoped(portfolio.user_id) as session:
        blended = (await session.execute(text(
            "SELECT quantity, round(avg_cost, 4), broker_count FROM v_positions_by_instrument"
            " WHERE uid = 'INTERNAL:SYN-LT'"))).one()
        qty = (await session.execute(text(
            "SELECT position_qty_at(:u, i.id, '2026-01-01') FROM instruments i"
            " WHERE uid = 'INTERNAL:SYN-LT'"), {"u": portfolio.user_id})).scalar_one()
    assert blended == (Decimal("13"), Decimal("3452.0915"), 2)
    assert qty == Decimal("13")


async def test_every_price_source_renders_in_provider_health(sessions):
    """A provider_health row for any price_source value (ECB included) must not 500."""
    from app.services.price_history import record_health
    from app.services.read import provider_health

    async with sessions.raw() as session:
        providers = (await session.execute(text(
            "SELECT unnest(enum_range(NULL::price_source))::text"))).scalars().all()
    for provider in providers:
        await record_health(sessions, provider, None)
    async with sessions.raw() as session:
        health = await provider_health(session)
    assert {h.provider for h in health} >= set(providers)
    assert next(h for h in health if h.provider == "ECB").label == "FX reference rates (ECB)"
