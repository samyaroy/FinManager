"""The backfill CLI: argument rules, a dry run that writes nothing, a real run
that resumes, and the --instrument filter."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import text

from app.scripts.backfill import parse_args, run_backfill, unknown_uids
from tests.history_support import (
    ScriptedFx,
    ScriptedHistory,
    at_ist,
    make_instrument,
    make_user,
    sources,
    trade,
    weekdays,
)

PEG = Decimal("3.6725")
NOW = at_ist(date(2026, 11, 13), 19)  # Friday evening: the NSE close is final
YESTERDAY = date(2026, 11, 12)


def closes(first: date, last: date, start: str) -> dict[date, Decimal]:
    price, out = Decimal(start), {}
    for day in weekdays(first, last):
        out[day] = price
        price += Decimal("0.75")
    return out


def usd_rates(first: date, last: date) -> dict[date, Decimal]:
    return {day: Decimal("88.00") for day in weekdays(first, last)}


# --- arguments ------------------------------------------------------------------


def test_allow_amend_needs_from():
    with pytest.raises(SystemExit) as exit_info:
        parse_args(["--allow-amend"])
    assert exit_info.value.code == 2


def test_to_before_from_is_refused():
    with pytest.raises(SystemExit):
        parse_args(["--from", "2026-11-10", "--to", "2026-11-01"])


def test_arguments_parse_to_dates_and_lists():
    args = parse_args([
        "--from", "2020-01-01", "--to", "2026-11-30", "--instrument", "A", "--instrument", "B",
        "--market", "IN", "--dry-run", "--allow-amend",
    ])
    assert (args.first, args.last) == (date(2020, 1, 1), date(2026, 11, 30))
    assert args.uids == ["A", "B"] and args.markets == ["IN"]
    assert args.dry_run and args.allow_amend


# --- against a database ---------------------------------------------------------


async def counts(sessions) -> dict[str, int]:
    tables = ("price_daily", "fx_rates", "ingest_runs", "provider_health", "networth_snapshots")
    async with sessions.raw() as session:
        return {
            table: (await session.execute(text(f"SELECT count(*) FROM {table}"))).scalar_one()
            for table in tables
        }


async def two_holdings(sessions):
    portfolio = await make_user(sessions)
    await make_instrument(sessions, uid="INTERNAL:SYN-ONE", symbol="ONE.NS")
    await make_instrument(sessions, uid="INTERNAL:SYN-TWO", symbol="TWO.NS")
    await trade(sessions, portfolio, "INTERNAL:SYN-ONE", date(2026, 11, 2), "4", "400")
    await trade(sessions, portfolio, "INTERNAL:SYN-TWO", date(2026, 11, 4), "2", "500")
    yahoo = ScriptedHistory({
        "ONE.NS": closes(date(2026, 10, 1), date(2026, 11, 13), "100"),
        "TWO.NS": closes(date(2026, 10, 1), date(2026, 11, 13), "250"),
    })
    fx = ScriptedFx(usd_rates(date(2026, 10, 1), date(2026, 11, 13)))
    return portfolio, yahoo, fx


@pytest.mark.integration
async def test_a_dry_run_writes_nothing_and_reports_what_it_would(sessions):
    _portfolio, yahoo, fx = await two_holdings(sessions)
    before = await counts(sessions)
    lines: list[str] = []

    report = await run_backfill(
        sessions, sources(yahoo=yahoo, fx=fx), aed_peg=PEG, now=NOW, dry_run=True,
        out=lines.append,
    )

    assert await counts(sessions) == before
    nse = next(m for m in report.markets if m.market == "IN")
    # ONE from 10-28, TWO from 10-30, both through Friday 11-13.
    assert nse.rows_written == len(weekdays(date(2026, 10, 28), date(2026, 11, 13))) + len(
        weekdays(date(2026, 10, 30), date(2026, 11, 13))
    )
    assert report.fx_rows > 0 and report.fx_rows % 2 == 0  # USD and AED on each date
    assert report.snapshots_written == 0
    assert any(line.startswith("IN") and "would write" in line for line in lines)
    assert any("skipped (dry run)" in line for line in lines)


@pytest.mark.integration
async def test_a_backfill_stores_closes_fx_and_snapshots_then_resumes(sessions):
    portfolio, yahoo, fx = await two_holdings(sessions)

    first = await run_backfill(
        sessions, sources(yahoo=yahoo, fx=fx), aed_peg=PEG, now=NOW, out=lambda _line: None
    )

    assert first.ok
    async with sessions.scoped(portfolio.user_id) as session:
        dates = (await session.execute(text(
            "SELECT min(as_of), max(as_of), count(*) FROM networth_snapshots"))).one()
        aed = (await session.execute(text(
            "SELECT rate FROM fx_rates WHERE base = 'AED' AND as_of = '2026-11-12'"))).scalar_one()
    # Every calendar date from the first trade (closes start 5 days earlier, so
    # it has a price) through yesterday.
    assert dates == (date(2026, 11, 2), YESTERDAY, 11)
    assert aed == (Decimal("88.00") / PEG).quantize(Decimal("0.0000000001"))
    calls = len(yahoo.calls)

    again = await run_backfill(
        sessions, sources(yahoo=yahoo, fx=fx), aed_peg=PEG, now=NOW, out=lambda _line: None
    )

    assert again.ok
    assert sum(m.rows_written for m in again.markets) == 0
    assert again.fx_rows == 0
    assert len(yahoo.calls) == calls  # nothing missing, nothing requested


@pytest.mark.integration
async def test_instrument_filter_fetches_only_that_instrument(sessions):
    _portfolio, yahoo, fx = await two_holdings(sessions)

    report = await run_backfill(
        sessions, sources(yahoo=yahoo, fx=fx), aed_peg=PEG, now=NOW,
        first=date(2026, 11, 9), uids=["INTERNAL:SYN-TWO"], markets=["IN"],
        out=lambda _line: None,
    )

    assert report.ok
    assert yahoo.calls == [(("TWO.NS",), date(2026, 11, 9), date(2026, 11, 13))]
    assert [m.market for m in report.markets] == ["IN"]
    assert await unknown_uids(sessions, ["INTERNAL:SYN-TWO", "INTERNAL:NOPE"]) == [
        "INTERNAL:NOPE"
    ]
