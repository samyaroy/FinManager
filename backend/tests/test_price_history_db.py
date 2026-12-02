"""Catch-up, idempotency and storage rules for price_daily, against a real database."""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.services.price_history import catch_up_market
from tests.history_support import (
    ScriptedHistory,
    at_ist,
    make_instrument,
    make_user,
    sources,
    trade,
    weekdays,
)

pytestmark = pytest.mark.integration

HOLIDAY = date(2026, 11, 9)  # a synthetic market holiday (a Monday)


def nse_closes(first: date, last: date, start_price: str = "100") -> dict[date, Decimal]:
    price = Decimal(start_price)
    closes = {}
    for day in weekdays(first, last):
        if day == HOLIDAY:
            continue
        closes[day] = price
        price += Decimal("1.05")
    return closes


async def stored_dates(sessions, instrument_id) -> list[date]:
    async with sessions.raw() as session:
        result = await session.execute(
            text("SELECT trade_date FROM price_daily WHERE instrument_id = :i ORDER BY trade_date"),
            {"i": instrument_id},
        )
        return list(result.scalars())


async def test_catch_up_fills_from_first_trade_and_twice_inserts_nothing(sessions):
    portfolio = await make_user(sessions)
    lt = await make_instrument(sessions, uid="INTERNAL:SYN-ALPHA", symbol="ALPHA.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-ALPHA", date(2026, 11, 2), "3", "300")
    yahoo = ScriptedHistory({"ALPHA.NS": nse_closes(date(2026, 10, 1), date(2026, 11, 13))})
    now = at_ist(date(2026, 11, 13), 19)  # Friday evening, after the close

    first = await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=now)

    expected = [d for d in weekdays(date(2026, 10, 28), date(2026, 11, 13)) if d != HOLIDAY]
    assert await stored_dates(sessions, lt) == expected  # first trade − 5 days onward
    assert first.rows_written == len(expected)
    assert first.earliest_changed == date(2026, 10, 28)
    assert yahoo.calls == [(("ALPHA.NS",), date(2026, 10, 28), date(2026, 11, 13))]

    async with sessions.raw() as session:
        before = (await session.execute(
            text("SELECT trade_date, close, fetched_at FROM price_daily WHERE instrument_id=:i"),
            {"i": lt})).all()
    second = await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=now)
    async with sessions.raw() as session:
        after = (await session.execute(
            text("SELECT trade_date, close, fetched_at FROM price_daily WHERE instrument_id=:i"),
            {"i": lt})).all()
    assert second.rows_written == 0
    assert sorted(before) == sorted(after)
    assert len(yahoo.calls) == 1  # nothing was missing, so nothing was requested


async def test_five_day_outage_is_filled_exactly(sessions):
    portfolio = await make_user(sessions)
    lt = await make_instrument(sessions, uid="INTERNAL:SYN-BETA", symbol="BETA.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-BETA", date(2026, 10, 20), "1", "100")
    yahoo = ScriptedHistory({"BETA.NS": nse_closes(date(2026, 10, 1), date(2026, 11, 13))})
    await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 6), 19))
    assert (await stored_dates(sessions, lt))[-1] == date(2026, 11, 6)

    # The machine is off from Saturday 7th to Friday 13th evening.
    result = await catch_up_market(
        "IN", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 13), 19)
    )

    filled = (await stored_dates(sessions, lt))[-4:]
    assert filled == [date(2026, 11, 10), date(2026, 11, 11), date(2026, 11, 12), date(2026, 11, 13)]
    assert result.rows_written == 4  # no Saturday, Sunday or holiday rows
    assert yahoo.calls[-1] == (("BETA.NS",), date(2026, 11, 7), date(2026, 11, 13))


async def test_a_session_before_the_close_is_final_is_not_requested(sessions):
    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-GAMMA", symbol="GAMMA.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-GAMMA", date(2026, 11, 10), "1", "100")
    yahoo = ScriptedHistory({"GAMMA.NS": nse_closes(date(2026, 11, 1), date(2026, 11, 13))})

    await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 13), 14))

    assert yahoo.calls[-1][2] == date(2026, 11, 12)  # 14:00 IST: today's close is not final


async def test_backdated_first_trade_fetches_only_the_missing_prefix(sessions):
    portfolio = await make_user(sessions)
    inst = await make_instrument(sessions, uid="INTERNAL:SYN-DELTA", symbol="DELTA.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-DELTA", date(2026, 11, 2), "1", "100")
    yahoo = ScriptedHistory({"DELTA.NS": nse_closes(date(2026, 9, 1), date(2026, 11, 13))})
    now = at_ist(date(2026, 11, 13), 19)
    await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=now)

    # A buy dated a month earlier is entered later: a new first trade.
    await trade(sessions, portfolio, "INTERNAL:SYN-DELTA", date(2026, 10, 1), "1", "90")
    result = await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=now)

    assert yahoo.calls[-1] == (("DELTA.NS",), date(2026, 9, 26), date(2026, 10, 27))
    assert (await stored_dates(sessions, inst))[0] == date(2026, 9, 28)  # first weekday
    assert result.earliest_changed == date(2026, 9, 28)


async def test_missing_symbol_is_recorded_not_skipped(sessions):
    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-GONE", symbol="GONE.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-GONE", date(2026, 11, 2), "1", "100")

    await catch_up_market(
        "IN", sessions, sources(yahoo=ScriptedHistory({})), now=at_ist(date(2026, 11, 13), 19)
    )

    async with sessions.raw() as session:
        run = (await session.execute(text(
            "SELECT status::text, symbols_missing, warnings FROM ingest_runs "
            "WHERE job = 'eod-in' ORDER BY started_at DESC LIMIT 1"))).one()
        health = (await session.execute(text(
            "SELECT consecutive_failures FROM provider_health WHERE provider = 'YFINANCE'"
        ))).scalar_one()
    assert run.status == "PARTIAL"
    assert run.symbols_missing == ["INTERNAL:SYN-GONE"]
    assert any("symbol not found" in w for w in run.warnings)
    assert health == 1


async def test_jump_with_a_split_event_warns_and_never_touches_the_ledger(sessions):
    from app.providers.base import CorporateAction, History

    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-SPLIT", symbol="SPLIT.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-SPLIT", date(2026, 11, 2), "10", "1000")
    closes = {d: Decimal("100") for d in weekdays(date(2026, 10, 28), date(2026, 11, 13))}
    for d in weekdays(date(2026, 11, 11), date(2026, 11, 13)):
        closes[d] = Decimal("50")  # a 2:1 split on the 11th

    class WithSplit(ScriptedHistory):
        async def get_history(self, symbols, start, end) -> History:
            history = await super().get_history(symbols, start, end)
            history.actions["SPLIT.NS"] = [
                CorporateAction("SPLIT.NS", date(2026, 11, 11), "SPLIT", "2:1")
            ]
            return history

    await catch_up_market(
        "IN", sessions, sources(yahoo=WithSplit({"SPLIT.NS": closes})),
        now=at_ist(date(2026, 11, 13), 19),
    )

    async with sessions.raw() as session:
        warnings = (await session.execute(text(
            "SELECT warnings FROM ingest_runs WHERE job='eod-in' "
            "ORDER BY started_at DESC LIMIT 1"))).scalar_one()
    async with sessions.scoped(portfolio.user_id) as session:
        ledger_rows = (await session.execute(text(
            "SELECT count(*) FROM transactions WHERE user_id = :u"),
            {"u": portfolio.user_id})).scalar_one()
    assert any("possible split/bonus: record the corporate action in the ledger" in w
               for w in warnings)
    assert ledger_rows == 1


async def test_old_rows_are_not_amended_without_the_flag(sessions):
    """A re-fetch that overlaps a stored close older than seven days keeps it, and says so."""
    portfolio = await make_user(sessions)
    inst = await make_instrument(sessions, uid="INTERNAL:SYN-OLD", symbol="OLD.NS")
    peer = await make_instrument(sessions, uid="INTERNAL:SYN-PEER", symbol="PEER.NS")
    for uid in ("INTERNAL:SYN-OLD", "INTERNAL:SYN-PEER"):
        await trade(sessions, portfolio, uid, date(2026, 10, 27), "1", "100")
    async with sessions.raw() as session:
        for instrument, day, close in [
            (inst, date(2026, 10, 27), "100"),
            (inst, date(2026, 10, 29), "99"),   # the provider now says 100
            (peer, date(2026, 10, 27), "50"),
            (peer, date(2026, 10, 28), "50"),   # OLD.NS has a hole here
            (peer, date(2026, 10, 29), "50"),
        ]:
            await session.execute(text(
                "INSERT INTO price_daily(instrument_id, trade_date, close, currency, source,"
                " staleness) VALUES (:i, :d, :c, 'INR', 'YFINANCE', 'EOD')"),
                {"i": instrument, "d": day, "c": Decimal(close)})
    yahoo = ScriptedHistory({
        "OLD.NS": {d: Decimal("100") for d in weekdays(date(2026, 10, 22), date(2026, 11, 13))},
        "PEER.NS": {d: Decimal("50") for d in weekdays(date(2026, 10, 22), date(2026, 11, 13))},
    })

    await catch_up_market("IN", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 13), 19))

    assert (("OLD.NS",), date(2026, 10, 28), date(2026, 11, 13)) in yahoo.calls  # from the hole
    async with sessions.raw() as session:
        kept = (await session.execute(text(
            "SELECT close FROM price_daily WHERE instrument_id=:i AND trade_date='2026-10-29'"),
            {"i": inst})).scalar_one()
        filled = (await session.execute(text(
            "SELECT close FROM price_daily WHERE instrument_id=:i AND trade_date='2026-10-28'"),
            {"i": inst})).scalar_one()
        warnings = (await session.execute(text(
            "SELECT warnings FROM ingest_runs WHERE job='eod-in' "
            "ORDER BY started_at DESC LIMIT 1"))).scalar_one()
    assert filled == Decimal("100")  # inserting an old row is backfill, and allowed
    assert kept == Decimal("99")  # amending one is not, without --allow-amend
    assert any("--allow-amend" in w for w in warnings)


async def test_allow_amend_replaces_an_old_close(sessions):
    portfolio = await make_user(sessions)
    inst = await make_instrument(sessions, uid="INTERNAL:SYN-AMEND", symbol="AMEND.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-AMEND", date(2026, 10, 27), "1", "100")
    async with sessions.raw() as session:
        await session.execute(text(
            "INSERT INTO price_daily(instrument_id, trade_date, close, currency, source, staleness)"
            " VALUES (:i, '2026-10-29', 99, 'INR', 'YFINANCE', 'EOD')"), {"i": inst})
    yahoo = ScriptedHistory(
        {"AMEND.NS": {d: Decimal("100") for d in weekdays(date(2026, 10, 22), date(2026, 11, 13))}}
    )

    await catch_up_market(
        "IN", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 13), 19),
        start=date(2026, 10, 22), allow_amend=True,
    )

    async with sessions.raw() as session:
        amended = (await session.execute(text(
            "SELECT close FROM price_daily WHERE instrument_id=:i AND trade_date='2026-10-29'"),
            {"i": inst})).scalar_one()
    assert amended == Decimal("100")
