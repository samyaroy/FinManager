from __future__ import annotations

from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import text

from app.core.config import get_settings
from app.db.session import Sessions, app_sessions, raw_session, session_scope
from app.providers.amfi_provider import AmfiProvider
from app.providers.coingecko_provider import CoinGeckoProvider
from app.providers.market_hours import Market, should_fetch
from app.providers.yfinance_provider import YahooFinanceProvider
from app.services.ingest_log import IngestRun, ingest_run, record_run
from app.services.partitions import DEFAULT_NOT_EMPTY, default_partition_rows, ensure_partitions
from app.services.price_history import (
    MARKET_JOBS,
    HistorySources,
    catch_up_fx,
    catch_up_market,
)
from app.services.schedules import generate_schedule_payments, post_due_schedule_payments
from app.services.snapshots import rebuild_networth_snapshots, snapshot_rebuild_from
from app.services.stream import QuoteBus

PROVIDER_CLASSES = {
    "YFINANCE": YahooFinanceProvider,
    "AMFI": AmfiProvider,
    "COINGECKO": CoinGeckoProvider,
}
USER_AGENT = {"User-Agent": "SuperMoney/1.0"}
# FX first: the SGB fallback converts COMEX gold at the stored USD→INR rate.
CATCH_UP_ORDER: tuple[Market, ...] = ("IN", "US", "MF", "CRYPTO", "SGB")


def http_client(timeout: float = 30) -> httpx.AsyncClient:
    return httpx.AsyncClient(timeout=timeout, headers=USER_AGENT, follow_redirects=True)


def _yesterday() -> date:
    """Yesterday in the scheduler's timezone: the last date every market has closed."""
    return datetime.now(ZoneInfo(get_settings().market_tz)).date() - timedelta(days=1)


async def fetch_prices(bus: QuoteBus) -> int:
    settings = get_settings()
    async with raw_session() as session:
        result = await session.execute(
            text(
                """SELECT ii.provider::text AS provider,ii.external_id,ii.instrument_id,
                          i.uid AS instrument_uid,i.exchange
                     FROM instrument_identifiers ii
                     JOIN instruments i ON i.id=ii.instrument_id
                    WHERE i.is_active
                      AND ii.provider IN ('YFINANCE','AMFI','COINGECKO')
                    ORDER BY ii.provider"""
            )
        )
        identifiers = result.mappings().all()
    total = 0
    now = datetime.now(UTC)
    # Every symbol asked for and not returned is recorded, rather than
    # skipped with `continue` and forgotten. Ticks run every minute, so the
    # run is logged only when something was missing or failed.
    misses = IngestRun("fetch-prices")
    async with http_client(20) as client:
        for provider_name, provider_class in PROVIDER_CLASSES.items():
            selected = [
                row
                for row in identifiers
                if row["provider"] == provider_name
                and should_fetch(provider_name, row["exchange"], now)
            ]
            if not selected:
                continue
            provider = (
                provider_class(client, settings.coingecko_demo_key)
                if provider_name == "COINGECKO"
                else provider_class(client)
            )
            try:
                quotes = await provider.get_quotes([row["external_id"] for row in selected])
                async with raw_session() as session:
                    for row in selected:
                        quote = quotes.get(row["external_id"])
                        if quote is None:
                            misses.symbols_missing.add(row["instrument_uid"])
                            misses.warn(f"{provider_name}: no quote for {row['external_id']}")
                            continue
                        await session.execute(
                            text(
                                """INSERT INTO price_snapshots(instrument_id,ts,price,currency,source,staleness) VALUES(:iid,:ts,:price,:currency,CAST(:source AS price_source),CAST(:staleness AS freshness)) ON CONFLICT DO NOTHING"""
                            ),
                            {
                                "iid": row["instrument_id"],
                                "ts": quote.as_of,
                                "price": quote.price,
                                "currency": quote.currency,
                                "source": quote.source,
                                "staleness": quote.staleness,
                            },
                        )
                        await bus.publish(
                            {
                                "instrumentUid": row["instrument_uid"],
                                "price": format(quote.price, "f"),
                                "currency": quote.currency,
                                "asOf": quote.as_of.isoformat(),
                            }
                        )
                        total += 1
                    await session.execute(
                        text(
                            """INSERT INTO provider_health(provider,last_success_at,last_failure_at,consecutive_failures,last_error) VALUES(CAST(:provider AS price_source),now(),NULL,0,NULL) ON CONFLICT(provider) DO UPDATE SET last_success_at=now(),consecutive_failures=0,last_error=NULL"""
                        ),
                        {"provider": provider_name},
                    )
            except Exception as exc:
                misses.errors.append(f"{provider_name}: {type(exc).__name__}: {exc}"[:300])
                misses.symbols_missing.update(row["instrument_uid"] for row in selected)
                async with raw_session() as session:
                    await session.execute(
                        text(
                            """INSERT INTO provider_health(provider,last_failure_at,consecutive_failures,last_error) VALUES(CAST(:provider AS price_source),now(),1,:error) ON CONFLICT(provider) DO UPDATE SET last_failure_at=now(),consecutive_failures=provider_health.consecutive_failures+1,last_error=:error"""
                        ),
                        {"provider": provider_name, "error": str(exc)[:500]},
                    )
    if misses.symbols_missing or misses.errors:
        misses.rows_upserted = total
        misses.cover(now.date(), now.date())
        async with raw_session() as session:
            await record_run(session, misses)
    return total


async def generate_payments_job() -> int:
    async with raw_session() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    total = 0
    for user_id in users:
        async with session_scope(user_id) as session:
            total += await generate_schedule_payments(session, date(date.today().year + 1, 3, 31))
            await post_due_schedule_payments(session)
    return total


# ---------------------------------------------------------------------------
# Partitions, end-of-day closes, FX, snapshots, catch-up
# ---------------------------------------------------------------------------


async def maintain_partitions_job(sessions: Sessions | None = None) -> int:
    """Keep price_snapshots partitions two months ahead; warn if DEFAULT holds rows."""
    sessions = sessions or app_sessions()
    async with ingest_run("maintain-partitions", sessions.raw) as run:
        async with sessions.raw() as session:
            created = await ensure_partitions(session)
            leftover = await default_partition_rows(session)
        run.rows_upserted = created
        if leftover:
            run.warn(DEFAULT_NOT_EMPTY.format(rows=leftover))
    return created


async def tick_retention_job(sessions: Sessions | None = None) -> int:
    """Monthly: drop price_snapshots partitions past the retention window whose
    ticks price_daily covers. A partition kept is reported with its reason."""
    sessions = sessions or app_sessions()
    days = get_settings().tick_retention_days
    async with ingest_run("tick-retention", sessions.raw) as run:
        async with sessions.raw() as session:
            rows = (
                await session.execute(
                    text("""SELECT partition_name, dropped, reason
                              FROM drop_old_price_snapshot_partitions(:days)"""),
                    {"days": days},
                )
            ).mappings().all()
        # rows_upserted counts partitions dropped for this job.
        run.rows_upserted = sum(1 for row in rows if row["dropped"])
        for row in rows:
            if not row["dropped"]:
                run.warn(f"kept {row['partition_name']}: {row['reason']}")
    return run.rows_upserted


async def rebuild_snapshots_from(
    sessions: Sessions, changed_from: date | None, run: IngestRun, through: date
) -> int:
    """Rebuild every user's snapshots from the earliest stale or missing date."""
    async with sessions.raw() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    written = 0
    for user_id in users:
        async with sessions.scoped(user_id) as session:
            stale_from = await snapshot_rebuild_from(session, user_id, through)
        candidates = [d for d in (changed_from, stale_from) if d is not None]
        if not candidates:
            continue
        first = min(candidates)
        if first > through:
            continue
        result = await rebuild_networth_snapshots(sessions, user_id, first, through)
        written += len(result.written)
        for warning in result.warnings:
            run.warn(warning)
        if result.failed:
            days = sorted(result.failed)
            run.errors.append(
                f"{len(days)} date(s) could not be valued, {days[0]}..{days[-1]}: "
                f"{result.failed[days[0]]}"
            )
    return written


async def eod_market_job(market: Market, sessions: Sessions | None = None) -> int:
    """Upsert one market's closes up to its last final session; re-snapshot
    any already-materialised date the new closes change."""
    settings = get_settings()
    sessions = sessions or app_sessions()
    async with http_client() as client:
        result = await catch_up_market(
            market, sessions, HistorySources.live(client, settings.coingecko_demo_key)
        )
    yesterday = _yesterday()
    if result.earliest_changed is not None and result.earliest_changed <= yesterday:
        async with ingest_run("snapshot-networth", sessions.raw) as run:
            run.cover(result.earliest_changed, yesterday)
            run.rows_upserted = await rebuild_snapshots_from(
                sessions, result.earliest_changed, run, yesterday
            )
    return result.rows_written


async def fx_daily_job(sessions: Sessions | None = None) -> int:
    settings = get_settings()
    sessions = sessions or app_sessions()
    async with http_client() as client:
        result = await catch_up_fx(
            sessions,
            HistorySources.live(client, settings.coingecko_demo_key),
            aed_peg=settings.aed_usd_peg,
        )
    return result.rows_written


async def snapshot_networth_job(sessions: Sessions | None = None) -> int:
    """08:30 IST: materialise yesterday, when every market has closed for it,
    plus any earlier date that is missing or stale."""
    sessions = sessions or app_sessions()
    yesterday = _yesterday()
    async with ingest_run("snapshot-networth", sessions.raw) as run:
        run.cover(yesterday, yesterday)
        run.rows_upserted = await rebuild_snapshots_from(sessions, yesterday, run, yesterday)
    return run.rows_upserted


async def catch_up_job(sessions: Sessions | None = None) -> int:
    """Startup and every six hours: whatever the machine missed while it was off.

    Partitions, then FX, then every market from its last stored close (or its
    first trade − 5 days), then every snapshot from the earliest date that
    changed or was never computed. A market that fails does not stop the rest.
    """
    settings = get_settings()
    sessions = sessions or app_sessions()
    async with ingest_run("catch-up", sessions.raw) as run:
        async with sessions.raw() as session:
            await ensure_partitions(session)
        changed: list[date] = []
        async with http_client() as client:
            sources = HistorySources.live(client, settings.coingecko_demo_key)
            try:
                fx = await catch_up_fx(sessions, sources, aed_peg=settings.aed_usd_peg)
                run.rows_upserted += fx.rows_written
                if fx.earliest_changed:
                    changed.append(fx.earliest_changed)
            except Exception as exc:
                run.errors.append(f"fx-daily: {type(exc).__name__}: {exc}"[:300])
            for market in CATCH_UP_ORDER:
                try:
                    result = await catch_up_market(market, sessions, sources)
                except Exception as exc:
                    run.errors.append(f"{MARKET_JOBS[market]}: {type(exc).__name__}: {exc}"[:300])
                    continue
                run.rows_upserted += result.rows_written
                if result.earliest_changed:
                    changed.append(result.earliest_changed)
        yesterday = _yesterday()
        first_changed = min(changed) if changed else None
        if first_changed:
            run.cover(first_changed, yesterday)
        snapshots = await rebuild_snapshots_from(sessions, first_changed, run, yesterday)
        if snapshots:
            run.warn(f"{snapshots} snapshot date(s) rebuilt")
    return run.rows_upserted
