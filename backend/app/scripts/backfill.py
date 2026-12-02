"""Backfill daily closes and FX rates, then rebuild the net-worth series.

    python -m app.scripts.backfill [--from 2020-01-01] [--to 2026-11-30]
                                   [--instrument UID ...] [--market IN ...]
                                   [--dry-run] [--allow-amend]

This runs the same code as the scheduled catch-up. Without --from, each
instrument starts five days before its first trade and only missing dates are
fetched, so running it again after an interruption resumes where it stopped.

With --from, every instrument is fetched again from that date. Stored closes
older than a week are kept, and each difference is warned about, unless you
pass --allow-amend: that is the only way to set app.allow_backdated_amend.

--dry-run fetches and compares but writes nothing: no closes, no FX, no run
log, no provider health and no snapshots.
"""

from __future__ import annotations

import argparse
import asyncio
import sys
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import Sessions, app_sessions
from app.providers.market_hours import Market
from app.services.ingest_log import IngestRun, ingest_run
from app.services.price_history import (
    MARKET_JOBS,
    CatchUpResult,
    HistorySources,
    catch_up_fx,
    catch_up_market,
)
from app.services.snapshots import rebuild_networth_snapshots, series_start

# FX always runs first, whatever --market says: US and Dubai holdings, and
# the SGB fallback, are converted at stored rates. It is one request a year.
MARKETS: tuple[Market, ...] = ("IN", "US", "MF", "CRYPTO", "SGB")


@dataclass
class BackfillReport:
    markets: list[CatchUpResult] = field(default_factory=list)
    fx_rows: int = 0
    snapshots_written: int = 0
    errors: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return not self.errors


def parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="python -m app.scripts.backfill",
        description="Backfill daily closes and FX, then rebuild net-worth snapshots.",
    )
    parser.add_argument(
        "--from", dest="first", type=date.fromisoformat, metavar="YYYY-MM-DD",
        help="refetch from this date (default: each instrument's first trade − 5 days, "
             "missing dates only)",
    )
    parser.add_argument(
        "--to", dest="last", type=date.fromisoformat, metavar="YYYY-MM-DD",
        help="stop at this date (default: each market's last final session)",
    )
    parser.add_argument(
        "--instrument", dest="uids", action="append", metavar="UID",
        help="only this instrument (repeatable)",
    )
    parser.add_argument(
        "--market", dest="markets", action="append", choices=MARKETS,
        help="only this market (repeatable; default: all)",
    )
    parser.add_argument("--dry-run", action="store_true", help="fetch and compare; write nothing")
    parser.add_argument(
        "--allow-amend", action="store_true",
        help="replace stored closes older than a week when the provider differs (needs --from)",
    )
    args = parser.parse_args(argv)
    if args.allow_amend and args.first is None:
        parser.error("--allow-amend needs --from: it refetches and replaces closes from that date")
    if args.first and args.last and args.last < args.first:
        parser.error("--to is before --from")
    return args


async def unknown_uids(sessions: Sessions, uids: Sequence[str]) -> list[str]:
    async with sessions.raw() as session:
        known = set(
            (
                await session.execute(
                    text("SELECT uid FROM instruments WHERE uid = ANY(:uids)"), {"uids": list(uids)}
                )
            ).scalars()
        )
    return sorted(set(uids) - known)


async def run_backfill(
    sessions: Sessions,
    sources: HistorySources,
    *,
    first: date | None = None,
    last: date | None = None,
    uids: Sequence[str] | None = None,
    markets: Sequence[Market] = MARKETS,
    allow_amend: bool = False,
    dry_run: bool = False,
    aed_peg: Decimal,
    now: datetime | None = None,
    out: Callable[[str], None] = print,
) -> BackfillReport:
    now = now or datetime.now(UTC)
    report = BackfillReport()
    mode = "would write" if dry_run else "written"

    try:
        fx = await catch_up_fx(
            sessions, sources, aed_peg=aed_peg, now=now, start=first, end=last, dry_run=dry_run
        )
        report.fx_rows = fx.rows_written
        out(f"FX       USD, AED → INR: {fx.rows_written} row(s) {mode}")
        _print_run(fx.run, out)
    except Exception as exc:
        report.errors.append(f"fx-daily: {type(exc).__name__}: {exc}")
        out(f"FX       FAILED: {type(exc).__name__}: {exc}")

    changed: list[date] = []
    for market in [m for m in MARKETS if m in markets]:
        try:
            result = await catch_up_market(
                market, sessions, sources, now=now, start=first, end=last, uids=uids,
                allow_amend=allow_amend, dry_run=dry_run,
            )
        except Exception as exc:
            report.errors.append(f"{MARKET_JOBS[market]}: {type(exc).__name__}: {exc}")
            out(f"{market:<8} FAILED: {type(exc).__name__}: {exc}")
            continue
        report.markets.append(result)
        if result.earliest_changed is not None:
            changed.append(result.earliest_changed)
        if not result.instruments:
            out(f"{market:<8} nothing held")
            continue
        windows = sorted({(lo, hi) for _uid, lo, hi in result.requested})
        span = (
            f"{len(windows)} window(s) {windows[0][0]}..{windows[-1][1]}"
            if windows else "nothing missing"
        )
        out(
            f"{market:<8} {result.instruments} instrument(s), {span}: "
            f"{result.rows_written} close(s) {mode}"
        )
        _print_run(result.run, out)

    yesterday = now.astimezone(ZoneInfo(get_settings().market_tz)).date() - timedelta(days=1)
    through = min(last, yesterday) if last else yesterday
    if dry_run:
        out(f"Snapshots: skipped (dry run); a real run rebuilds through {through}")
        return report
    report.snapshots_written = await _rebuild(sessions, first, through, report, out)
    return report


async def _rebuild(
    sessions: Sessions,
    first: date | None,
    through: date,
    report: BackfillReport,
    out: Callable[[str], None],
) -> int:
    async with sessions.raw() as session:
        users = (await session.execute(text("SELECT id FROM users ORDER BY id"))).scalars().all()
    written = 0
    async with ingest_run("snapshot-networth", sessions.raw) as run:
        for user_id in users:
            async with sessions.scoped(user_id) as session:
                start = await series_start(session, user_id)
            if start is None:
                continue
            lo = max(first, start) if first else start
            if lo > through:
                continue
            run.cover(lo, through)
            result = await rebuild_networth_snapshots(sessions, user_id, lo, through)
            written += len(result.written)
            for warning in result.warnings:
                run.warn(warning)
            if result.failed:
                days = sorted(result.failed)
                message = (
                    f"{len(days)} date(s) could not be valued, {days[0]}..{days[-1]}: "
                    f"{result.failed[days[0]]}"
                )
                run.errors.append(message)
                report.errors.append(f"snapshot-networth: {message}")
        run.rows_upserted = written
    out(f"Snapshots: {written} date(s) rebuilt through {through}")
    _print_run(run, out)
    return written


def _print_run(run: IngestRun | None, out: Callable[[str], None]) -> None:
    if run is None:
        return
    if run.symbols_missing:
        out(f"         missing: {', '.join(sorted(run.symbols_missing))}")
    for warning in run.warnings:
        out(f"         ! {warning}")
    for error in run.errors:
        out(f"         ✗ {error}")


async def main_async(argv: Sequence[str] | None = None) -> int:
    from app.workers.jobs import http_client

    args = parse_args(argv)
    settings = get_settings()
    sessions = app_sessions()
    if args.uids:
        unknown = await unknown_uids(sessions, args.uids)
        if unknown:
            print(f"Unknown instrument(s): {', '.join(unknown)}", file=sys.stderr)
            return 2
    async with http_client() as client:
        report = await run_backfill(
            sessions,
            HistorySources.live(client, settings.coingecko_demo_key),
            first=args.first,
            last=args.last,
            uids=args.uids,
            markets=args.markets or MARKETS,
            allow_amend=args.allow_amend,
            dry_run=args.dry_run,
            aed_peg=settings.aed_usd_peg,
        )
    if not report.ok:
        print(f"Finished with {len(report.errors)} error(s).", file=sys.stderr)
        return 1
    return 0


def main() -> None:
    sys.exit(asyncio.run(main_async()))


if __name__ == "__main__":
    main()
