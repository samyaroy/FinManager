"""FX, US, SGB, mutual-fund and crypto catch-up against a real database.

Synthetic instruments and prices only.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.providers.base import History, Quote
from app.providers.ibja_provider import GOLD_999, rate_bar
from app.services.price_history import (
    AED_SOURCE,
    FX_SOURCE,
    catch_up_fx,
    catch_up_market,
)
from tests.history_support import (
    ScriptedFx,
    ScriptedHistory,
    add_fx,
    at_ist,
    make_instrument,
    make_user,
    sources,
    trade,
    weekdays,
)

pytestmark = pytest.mark.integration

PEG = Decimal("3.6725")


async def stored(sessions, instrument_id) -> dict[date, tuple[Decimal, str, str]]:
    async with sessions.raw() as session:
        rows = await session.execute(
            text("SELECT trade_date, close, source::text, staleness::text FROM price_daily"
                 " WHERE instrument_id = :i ORDER BY trade_date"),
            {"i": instrument_id},
        )
        return {r[0]: (r[1], r[2], r[3]) for r in rows}


async def last_run(sessions, job: str):
    async with sessions.raw() as session:
        return (await session.execute(
            text("SELECT status::text AS status, symbols_missing, warnings FROM ingest_runs"
                 " WHERE job = :j ORDER BY started_at DESC LIMIT 1"), {"j": job})).one()


# --- FX ------------------------------------------------------------------------------


async def test_fx_writes_usd_and_the_aed_peg_and_keeps_a_manual_rate(sessions):
    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-FXA", symbol="FXA.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-FXA", date(2026, 11, 2), "1", "100")
    await add_fx(sessions, "USD", date(2026, 11, 4), "90.00")  # entered by hand
    fx = ScriptedFx({d: Decimal("88.25") for d in weekdays(date(2026, 10, 1), date(2026, 11, 13))})
    now = at_ist(date(2026, 11, 13), 23)

    first = await catch_up_fx(sessions, sources(fx=fx), aed_peg=PEG, now=now)

    assert fx.calls == [(date(2026, 10, 26), date(2026, 11, 13))]  # first trade − 7 days
    async with sessions.raw() as session:
        rows = {
            (r.base, r.as_of): (r.rate, r.source)
            for r in await session.execute(text(
                "SELECT trim(base::text) AS base, as_of, rate, source FROM fx_rates"))
        }
    assert rows[("USD", date(2026, 11, 3))] == (Decimal("88.25"), FX_SOURCE)
    assert rows[("AED", date(2026, 11, 3))] == (
        (Decimal("88.25") / PEG).quantize(Decimal("0.0000000001")), AED_SOURCE
    )
    assert rows[("USD", date(2026, 11, 4))] == (Decimal("90.00"), "test")  # not overwritten
    assert ("USD", date(2026, 11, 7)) not in rows  # no ECB publication on a Saturday
    assert first.earliest_changed == date(2026, 10, 26)

    again = await catch_up_fx(sessions, sources(fx=fx), aed_peg=PEG, now=now)
    assert again.rows_written == 0 and len(fx.calls) == 1


# --- US ------------------------------------------------------------------------------


async def test_a_tuesday_morning_run_in_india_stores_mondays_us_close(sessions):
    portfolio = await make_user(sessions)
    us = await make_instrument(
        sessions, uid="INTERNAL:SYN-USB", currency="USD", exchange="NYSE", country="US",
        symbol="USB",
    )
    await add_fx(sessions, "USD", date(2026, 10, 26), "88.00")
    await trade(sessions, portfolio, "INTERNAL:SYN-USB", date(2026, 10, 28), "2", "17600")
    closes = {d: Decimal("50.00") for d in weekdays(date(2026, 10, 19), date(2026, 11, 6))}
    yahoo = ScriptedHistory({"USB": closes}, market="US", currency="USD")

    await catch_up_market("US", sessions, sources(yahoo=yahoo), now=at_ist(date(2026, 11, 3), 7, 30))

    assert yahoo.calls[-1][2] == date(2026, 11, 2)  # Monday in New York; Tuesday not yet
    assert max(await stored(sessions, us)) == date(2026, 11, 2)


# --- SGB -----------------------------------------------------------------------------


class ScriptedIbja:
    """Like IbjaProvider: one 30-day PDF, whatever window is asked for."""

    def __init__(self, rows: dict[date, tuple[str | None, str | None]]) -> None:
        self.rows = rows
        self.calls: list[tuple[date, date]] = []

    async def get_history(self, symbols, start, end) -> History:
        self.calls.append((start, end))
        history = History()
        history.covered_from[GOLD_999] = min(self.rows)
        for day, (am, pm) in sorted(self.rows.items()):
            if start <= day <= end:
                history.add(rate_bar(day, am and Decimal(am), pm and Decimal(pm)))
        return history


SGB_HOLIDAY = date(2026, 10, 20)


async def sgb_holding(sessions):
    portfolio = await make_user(sessions)
    sgb = await make_instrument(
        sessions, uid="INTERNAL:SYN-SGB", kind="SGB", legal_form="GOVT_SECURITY",
        provider=None,
    )
    for day in weekdays(date(2026, 9, 21), date(2026, 11, 13)):
        await add_fx(sessions, "USD", day, "88.00")
    await trade(sessions, portfolio, "INTERNAL:SYN-SGB", date(2026, 10, 5), "10", "60000")
    pdf = {d: ("125010", "125610") for d in weekdays(date(2026, 10, 15), date(2026, 11, 12))}
    del pdf[SGB_HOLIDAY]
    pdf[date(2026, 11, 13)] = ("125430", None)  # only the AM rate is out yet
    gold = {d: Decimal("2650.40") for d in weekdays(date(2026, 9, 21), date(2026, 10, 16))}
    yahoo = ScriptedHistory({"GC=F": gold}, market="US", currency="USD")
    return sgb, ScriptedIbja(pdf), yahoo


async def test_sgb_marks_ibja_pm_then_derived_before_the_pdf(sessions):
    sgb, ibja, yahoo = await sgb_holding(sessions)

    await catch_up_market(
        "SGB", sessions, sources(ibja=ibja, yahoo=yahoo), now=at_ist(date(2026, 11, 13), 19)
    )

    rows = await stored(sessions, sgb)
    derived = [d for d, (_c, source, _s) in rows.items() if source == "DERIVED"]
    assert derived == weekdays(date(2026, 9, 30), date(2026, 10, 14))  # first trade − 5 days on
    # 2650.40 × 88.00 ÷ 31.1035
    assert rows[date(2026, 10, 1)] == (Decimal("7498.680213"), "DERIVED", "DERIVED")
    assert rows[date(2026, 10, 15)] == (Decimal("12561"), "IBJA", "EOD")  # PM ÷ 10
    assert SGB_HOLIDAY not in rows and date(2026, 10, 17) not in rows  # holiday, Saturday
    assert rows[date(2026, 11, 13)] == (Decimal("12543"), "IBJA", "DELAYED")  # AM ÷ 10
    assert yahoo.calls == [(("GC=F",), date(2026, 9, 30), date(2026, 10, 14))]
    run = await last_run(sessions, "eod-sgb")
    assert any("read several percent low" in w for w in run.warnings)


async def test_a_delayed_sgb_mark_is_replaced_by_the_pm_rate_on_a_later_run(sessions):
    # The amendment guard compares with the database's real CURRENT_DATE, so
    # this scenario has to sit inside the last week of real time.
    friday = date.today() - timedelta(days=1)
    while friday.weekday() > 4:
        friday -= timedelta(days=1)
    portfolio = await make_user(sessions)
    sgb = await make_instrument(
        sessions, uid="INTERNAL:SYN-SGB2", kind="SGB", legal_form="GOVT_SECURITY", provider=None,
    )
    await trade(sessions, portfolio, "INTERNAL:SYN-SGB2", friday - timedelta(days=10), "1", "6000")
    pdf = {d: ("125010", "125610") for d in weekdays(friday - timedelta(days=30), friday)}
    pdf[friday] = ("125430", None)
    ibja = ScriptedIbja(pdf)
    await catch_up_market("SGB", sessions, sources(ibja=ibja), now=at_ist(friday, 19))
    assert (await stored(sessions, sgb))[friday] == (Decimal("12543"), "IBJA", "DELAYED")

    ibja.rows[friday] = ("125430", "125605")  # the PM rate, published later
    result = await catch_up_market(
        "SGB", sessions, sources(ibja=ibja), now=at_ist(friday + timedelta(days=1), 10)
    )

    assert (await stored(sessions, sgb))[friday] == (Decimal("12560.5"), "IBJA", "EOD")
    assert result.rows_written == 1 and result.earliest_changed == friday
    assert ibja.calls[-1][0] == friday  # asked again from the provisional row


# --- Mutual funds --------------------------------------------------------------------


class ScriptedNavAll:
    """AMFI's NAVAll: the latest NAV of every scheme, dated by the NAV's own date."""

    def __init__(self, navs: dict[str, tuple[date, str]]) -> None:
        self.navs = navs
        self.calls = 0

    async def get_quotes(self, symbols):
        self.calls += 1
        return {
            code: Quote(code, Decimal(nav), "INR", datetime.combine(day, time(0), tzinfo=UTC),
                        "AMFI", "EOD")
            for code, (day, nav) in self.navs.items() if code in symbols
        }


async def test_mf_backfills_from_mfapi_then_takes_the_daily_nav_from_navall(sessions):
    portfolio = await make_user(sessions)
    mf = await make_instrument(
        sessions, uid="INTERNAL:SYN-MF", kind="MUTUAL_FUND", legal_form="MF_SCHEME",
        exchange=None, provider="AMFI", symbol="900010",
    )
    await trade(sessions, portfolio, "INTERNAL:SYN-MF", date(2026, 11, 2), "12.345", "1000")
    history = {d: Decimal("81.0000") for d in weekdays(date(2026, 10, 1), date(2026, 11, 13))}
    mfapi = ScriptedHistory({"900010": history}, market="MF", source="AMFI")
    navall = ScriptedNavAll({"900010": (date(2026, 11, 13), "81.0000")})

    await catch_up_market(
        "MF", sessions, sources(mfapi=mfapi, amfi_latest=navall),
        now=at_ist(date(2026, 11, 13), 23, 30),
    )
    assert mfapi.calls == [(("900010",), date(2026, 10, 28), date(2026, 11, 13))]

    # Monday night: only Monday's NAV is missing, and NAVAll has it.
    navall.navs["900010"] = (date(2026, 11, 16), "81.5000")
    await catch_up_market(
        "MF", sessions, sources(mfapi=mfapi, amfi_latest=navall),
        now=at_ist(date(2026, 11, 16), 23, 30),
    )
    assert len(mfapi.calls) == 1
    assert (await stored(sessions, mf))[date(2026, 11, 16)] == (
        Decimal("81.5000"), "AMFI", "EOD"
    )

    # Tuesday night, before Tuesday's NAV is out: nothing to store, nothing missing.
    await catch_up_market(
        "MF", sessions, sources(mfapi=mfapi, amfi_latest=navall),
        now=at_ist(date(2026, 11, 17), 23, 30),
    )
    run = await last_run(sessions, "eod-mf")
    assert run.status == "OK" and not run.symbols_missing
    assert max(await stored(sessions, mf)) == date(2026, 11, 16)


# --- Crypto --------------------------------------------------------------------------


async def test_crypto_has_a_close_every_utc_day_including_weekends(sessions):
    portfolio = await make_user(sessions)
    coin = await make_instrument(
        sessions, uid="INTERNAL:SYN-COIN", kind="CRYPTO", exchange=None, country=None,
        provider="COINGECKO", symbol="syn-coin",
    )
    await trade(sessions, portfolio, "INTERNAL:SYN-COIN", date(2026, 11, 7), "0.5", "2500000")
    every_day = {
        date(2026, 10, 25) + timedelta(days=n): Decimal("5000000") for n in range(25)
    }
    gecko = ScriptedHistory({"syn-coin": every_day}, market="CRYPTO", source="COINGECKO")
    now = datetime(2026, 11, 14, 0, 30, tzinfo=UTC)  # the 13th's close is final

    first = await catch_up_market("CRYPTO", sessions, sources(coingecko=gecko), now=now)
    again = await catch_up_market("CRYPTO", sessions, sources(coingecko=gecko), now=now)

    assert sorted(await stored(sessions, coin)) == [
        date(2026, 11, 2) + timedelta(days=n) for n in range(12)
    ]
    assert first.rows_written == 12 and again.rows_written == 0 and len(gecko.calls) == 1
