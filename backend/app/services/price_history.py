"""Daily price history: decide what is missing, fetch it, check it, store it.

Every entry point (the end-of-day jobs, startup and periodic catch-up, a new
holding, the backfill CLI) goes through `catch_up_market` and `catch_up_fx`.
What to fetch is derived from the data rather than from bookkeeping: each held
instrument needs a close from five days before its first trade up to the
latest final session, minus what price_daily already holds. That makes every
run idempotent and resumable: a run interrupted half way simply leaves less
missing for the next one.

Income and cash flows never enter anything here: providers are given market
symbols and dates, nothing else.
"""

from __future__ import annotations

import asyncio
from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import Sessions
from app.providers.amfi_provider import AmfiProvider, MfApiHistoryProvider, navs_as_bars
from app.providers.base import DailyBar, History, HistoryProvider
from app.providers.coingecko_provider import CoinGeckoHistoryProvider
from app.providers.fx_provider import FxHistoryProvider
from app.providers.ibja_provider import (
    GOLD_999,
    LOW_MARK_WARNING,
    IbjaProvider,
    derive_gold_marks,
)
from app.providers.market_hours import Market, has_trading_day, latest_final_date, market_for
from app.providers.yfinance_provider import YahooHistoryProvider
from app.services.ingest_log import IngestRun, ingest_run
from app.services.partitions import DEFAULT_NOT_EMPTY, default_partition_rows, ensure_partitions

MARKET_JOBS: dict[Market, str] = {
    "IN": "eod-in",
    "US": "eod-us",
    "MF": "eod-mf",
    "CRYPTO": "eod-crypto",
    "SGB": "eod-sgb",
}
FX_JOB = "fx-daily"
# Which provider_health row a market's fetch reports to.
MARKET_PROVIDER: dict[Market, str] = {
    "IN": "YFINANCE",
    "US": "YFINANCE",
    "MF": "AMFI",
    "CRYPTO": "COINGECKO",
    "SGB": "IBJA",
}
IDENTIFIER_PROVIDER: dict[Market, str] = {
    "IN": "YFINANCE",
    "US": "YFINANCE",
    "MF": "AMFI",
    "CRYPTO": "COINGECKO",
}
BACKFILL_LEAD_DAYS = 5
STALE_AFTER_TRADING_DAYS = 5
GAP_LOOKBACK_DAYS = 30
AMEND_WINDOW_DAYS = 7
GOLD_FUTURES = "GC=F"
FX_SOURCE = "Frankfurter/ECB"
AED_SOURCE = "Frankfurter/ECB USD ÷ AED peg"
MAX_WARNINGS = 40

_RANK = {"DERIVED": 1, "DELAYED": 2, "EOD": 3, "MANUAL": 4}

_UPSERT = text("""
    INSERT INTO price_daily (instrument_id, trade_date, close, adj_close, currency, source, staleness)
    VALUES (:iid, :trade_date, :close, :adj_close, :currency,
            CAST(:source AS price_source), CAST(:staleness AS freshness))
    ON CONFLICT (instrument_id, trade_date) DO UPDATE SET
      close = EXCLUDED.close, adj_close = EXCLUDED.adj_close, currency = EXCLUDED.currency,
      source = EXCLUDED.source, staleness = EXCLUDED.staleness, fetched_at = now()
    WHERE (price_daily.close, price_daily.adj_close, price_daily.currency,
           price_daily.source, price_daily.staleness)
          IS DISTINCT FROM
          (EXCLUDED.close, EXCLUDED.adj_close, EXCLUDED.currency,
           EXCLUDED.source, EXCLUDED.staleness)
      -- An estimate never replaces a published close, nor AM a PM rate.
      AND (CASE EXCLUDED.staleness WHEN 'DERIVED' THEN 1 WHEN 'DELAYED' THEN 2
                                   WHEN 'EOD' THEN 3 ELSE 4 END)
       >= (CASE price_daily.staleness WHEN 'DERIVED' THEN 1 WHEN 'DELAYED' THEN 2
                                      WHEN 'EOD' THEN 3 ELSE 4 END)
      -- The same test as the guard trigger, so an old row is left alone
      -- rather than aborting the batch.
      AND (price_daily.trade_date >= CURRENT_DATE - 7
           OR COALESCE(current_setting('app.allow_backdated_amend', true), 'off') = 'on')
""")


# ---------------------------------------------------------------------------
# What is held, and what each holding still needs
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class HeldInstrument:
    instrument_id: UUID
    uid: str
    kind: str
    market: Market
    symbol: str
    currency: str
    first_trade: date


@dataclass(frozen=True)
class Coverage:
    first: date
    last: date
    earliest_gap: date | None = None


async def first_trades(sessions: Sessions) -> dict[UUID, date]:
    """Each instrument's first non-reversed trade date across every user.

    transactions is forced-RLS, so this reads it once per user inside that
    user's scope; a raw session would silently see nothing.
    """
    async with sessions.raw() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    first: dict[UUID, date] = {}
    for user_id in users:
        async with sessions.scoped(user_id) as session:
            result = await session.execute(
                text("""
                    SELECT t.instrument_id, min(t.trade_date) AS first_trade
                      FROM transactions t
                     WHERE t.user_id = :uid AND t.instrument_id IS NOT NULL
                       AND t.txn_type <> 'REVERSAL'
                       AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.reverses_id = t.id)
                     GROUP BY t.instrument_id
                """),
                {"uid": user_id},
            )
            for row in result.mappings():
                current = first.get(row["instrument_id"])
                if current is None or row["first_trade"] < current:
                    first[row["instrument_id"]] = row["first_trade"]
    return first


async def held_instruments(
    sessions: Sessions, markets: Iterable[Market] | None = None, uids: Iterable[str] | None = None
) -> list[HeldInstrument]:
    first = await first_trades(sessions)
    if not first:
        return []
    wanted_markets = set(markets) if markets is not None else None
    wanted_uids = set(uids) if uids is not None else None
    async with sessions.raw() as session:
        result = await session.execute(
            text("""
                SELECT i.id, i.uid, i.kind::text AS kind, i.exchange, trim(i.country) AS country,
                       trim(i.currency::text) AS currency,
                       COALESCE(json_object_agg(ii.provider, ii.external_id)
                                FILTER (WHERE ii.provider IS NOT NULL), '{}') AS ids
                  FROM instruments i
                  LEFT JOIN instrument_identifiers ii ON ii.instrument_id = i.id
                 WHERE i.id = ANY(:ids) AND i.is_active
                 GROUP BY i.id
            """),
            {"ids": list(first)},
        )
        rows = result.mappings().all()
    held: list[HeldInstrument] = []
    for row in rows:
        market = market_for(row["kind"], row["exchange"], row["country"])
        if market is None:
            continue  # Dubai and unlisted instruments are priced by hand
        if wanted_markets is not None and market not in wanted_markets:
            continue
        if wanted_uids is not None and row["uid"] not in wanted_uids:
            continue
        symbol = GOLD_999 if market == "SGB" else row["ids"].get(IDENTIFIER_PROVIDER[market])
        if not symbol:
            continue
        held.append(
            HeldInstrument(
                row["id"], row["uid"], row["kind"], market, symbol, row["currency"],
                first[row["id"]],
            )
        )
    return sorted(held, key=lambda item: item.uid)


async def coverage(
    session: AsyncSession, instrument_ids: Sequence[UUID], today: date
) -> dict[UUID, Coverage]:
    """What price_daily holds for each instrument, and its earliest recent hole.

    A hole is a date on which another instrument of the same market has a
    close and this one does not: the observed trading calendar, since there
    is no holiday table. A DELAYED row (IBJA's AM rate before the PM rate is
    out) is a hole too, so a later run asks again and the EOD rate replaces
    it. Only the last GAP_LOOKBACK_DAYS are checked, so a day a provider
    genuinely never had is not re-requested forever.
    """
    if not instrument_ids:
        return {}
    result = await session.execute(
        text("""
            WITH own AS (
              SELECT instrument_id, min(trade_date) AS first, max(trade_date) AS last
                FROM price_daily WHERE instrument_id = ANY(:ids) GROUP BY instrument_id
            ), calendar AS (
              SELECT DISTINCT trade_date FROM price_daily
               WHERE instrument_id = ANY(:ids) AND trade_date >= :since
            )
            SELECT o.instrument_id, o.first, o.last,
                   LEAST(
                     (SELECT min(c.trade_date) FROM calendar c
                       WHERE c.trade_date BETWEEN o.first AND o.last
                         AND NOT EXISTS (SELECT 1 FROM price_daily p
                                          WHERE p.instrument_id = o.instrument_id
                                            AND p.trade_date = c.trade_date)),
                     (SELECT min(p.trade_date) FROM price_daily p
                       WHERE p.instrument_id = o.instrument_id
                         AND p.trade_date >= :since AND p.staleness = 'DELAYED')
                   ) AS earliest_gap
              FROM own o
        """),
        {"ids": list(instrument_ids), "since": today - timedelta(days=GAP_LOOKBACK_DAYS)},
    )
    return {
        row["instrument_id"]: Coverage(row["first"], row["last"], row["earliest_gap"])
        for row in result.mappings()
    }


def windows_needed(
    need_from: date, end: date, held: Coverage | None
) -> list[tuple[date, date]]:
    """The date windows to request for one instrument (pure; unit-tested)."""
    if need_from > end:
        return []
    if held is None:
        return [(need_from, end)]
    windows: list[tuple[date, date]] = []
    if need_from < held.first:
        windows.append((need_from, held.first - timedelta(days=1)))
    tail_from = held.last + timedelta(days=1)
    if held.earliest_gap is not None:
        tail_from = min(tail_from, held.earliest_gap)
    if tail_from <= end:
        windows.append((max(tail_from, need_from), end))
    return windows


# ---------------------------------------------------------------------------
# Providers
# ---------------------------------------------------------------------------


@dataclass
class HistorySources:
    yahoo: HistoryProvider
    mfapi: HistoryProvider
    coingecko: HistoryProvider
    ibja: HistoryProvider
    amfi_latest: AmfiProvider
    fx: FxHistoryProvider

    @classmethod
    def live(cls, client: httpx.AsyncClient, coingecko_key: str | None) -> HistorySources:
        return cls(
            yahoo=YahooHistoryProvider(client),
            mfapi=MfApiHistoryProvider(client),
            coingecko=CoinGeckoHistoryProvider(client, coingecko_key),
            ibja=IbjaProvider(client),
            amfi_latest=AmfiProvider(client),
            fx=FxHistoryProvider(client),
        )


# ---------------------------------------------------------------------------
# Storing bars
# ---------------------------------------------------------------------------


@dataclass
class StoreResult:
    written: int = 0
    earliest_changed: date | None = None
    held_back_old: int = 0
    held_back_adjusted: int = 0

    def changed(self, day: date) -> None:
        self.written += 1
        if self.earliest_changed is None or day < self.earliest_changed:
            self.earliest_changed = day


def jump_limit(market: Market) -> Decimal:
    return Decimal("0.40") if market == "CRYPTO" else Decimal("0.20")


async def store_bars(
    session: AsyncSession,
    instrument: HeldInstrument,
    bars: Sequence[DailyBar],
    run: IngestRun,
    *,
    split_dates: set[date] | None = None,
    allow_amend: bool = False,
    today: date,
    dry_run: bool = False,
) -> StoreResult:
    """Check and upsert one instrument's bars; returns what actually changed."""
    outcome = StoreResult()
    if not bars:
        return outcome
    ordered = sorted({bar.trade_date: bar for bar in bars}.values(), key=lambda b: b.trade_date)
    first, last = ordered[0].trade_date, ordered[-1].trade_date
    existing = {
        row["trade_date"]: row
        for row in (
            await session.execute(
                text("""
                    SELECT trade_date, close, adj_close, trim(currency::text) AS currency,
                           source::text AS source, staleness::text AS staleness
                      FROM price_daily
                     WHERE instrument_id = :iid AND trade_date BETWEEN :first AND :last
                """),
                {"iid": instrument.instrument_id, "first": first, "last": last},
            )
        ).mappings()
    }
    previous = (
        await session.execute(
            text("""
                SELECT close FROM price_daily
                 WHERE instrument_id = :iid AND trade_date < :first
                 ORDER BY trade_date DESC LIMIT 1
            """),
            {"iid": instrument.instrument_id, "first": first},
        )
    ).scalar_one_or_none()
    limit = jump_limit(instrument.market)
    protected_before = today - timedelta(days=AMEND_WINDOW_DAYS - 1)
    params: list[dict] = []
    for bar in ordered:
        if previous is not None and previous > 0:
            move = abs(bar.close / previous - 1)
            if move > limit:
                pct = (move * 100).quantize(Decimal("0.1"))
                if split_dates and bar.trade_date in split_dates:
                    run.warn(
                        f"{instrument.uid} {bar.trade_date}: close moved {pct}%; possible "
                        "split/bonus: record the corporate action in the ledger"
                    )
                else:
                    run.warn(f"{instrument.uid} {bar.trade_date}: close moved {pct}% in one session")
        previous = bar.close
        old = existing.get(bar.trade_date)
        if old is not None:
            same = (
                old["close"] == bar.close
                and old["adj_close"] == bar.adj_close
                and old["currency"] == bar.currency
                and old["source"] == bar.source
                and old["staleness"] == bar.staleness
            )
            if same or _RANK.get(bar.staleness, 4) < _RANK.get(old["staleness"], 4):
                continue
            if bar.trade_date < protected_before and not allow_amend:
                if old["close"] == bar.close:
                    outcome.held_back_adjusted += 1
                else:
                    outcome.held_back_old += 1
                continue
        params.append(
            {
                "iid": instrument.instrument_id,
                "trade_date": bar.trade_date,
                "close": bar.close,
                "adj_close": bar.adj_close,
                "currency": bar.currency,
                "source": bar.source,
                "staleness": bar.staleness,
            }
        )
        outcome.changed(bar.trade_date)
    if outcome.held_back_old:
        run.warn(
            f"{instrument.uid}: provider's close differs from {outcome.held_back_old} stored "
            f"row(s) older than {AMEND_WINDOW_DAYS} days; kept the stored values "
            "(re-run backfill with --allow-amend to accept)"
        )
    if params and not dry_run:
        if allow_amend:
            await session.execute(text("SELECT set_config('app.allow_backdated_amend', 'on', true)"))
        await session.execute(_UPSERT, params)
        await bridge_latest(session, instrument.instrument_id, ordered[-1])
    return outcome


async def bridge_latest(session: AsyncSession, instrument_id: UUID, newest: DailyBar) -> None:
    """Feed the newest close into price_snapshots so latest_prices moves forward.

    Only the newest close is bridged, and only if it is newer than what
    latest_prices holds: older closes could never win there, and writing a
    backfilled 2021 close as a tick would land in a partition nobody keeps.
    The trigger on price_snapshots does the rest, and ignores it if a newer
    live tick already exists.
    """
    current = (
        await session.execute(
            text("SELECT ts FROM latest_prices WHERE instrument_id = :iid"), {"iid": instrument_id}
        )
    ).scalar_one_or_none()
    if current is not None and current >= newest.closed_at:
        return
    await ensure_partitions(session, newest.closed_at.date(), newest.closed_at.date())
    await session.execute(
        text("""
            INSERT INTO price_snapshots (instrument_id, ts, price, currency, source, staleness)
            VALUES (:iid, :ts, :price, :currency, CAST(:source AS price_source),
                    CAST(:staleness AS freshness))
            ON CONFLICT DO NOTHING
        """),
        {
            "iid": instrument_id,
            "ts": newest.closed_at,
            "price": newest.close,
            "currency": newest.currency,
            "source": newest.source,
            "staleness": newest.staleness,
        },
    )


async def record_health(
    sessions: Sessions, provider: str, error: str | None
) -> None:
    async with sessions.raw() as session:
        if error is None:
            await session.execute(
                text("""
                    INSERT INTO provider_health(provider, last_success_at, consecutive_failures)
                    VALUES (CAST(:p AS price_source), now(), 0)
                    ON CONFLICT (provider) DO UPDATE SET
                      last_success_at = now(), consecutive_failures = 0, last_error = NULL
                """),
                {"p": provider},
            )
        else:
            await session.execute(
                text("""
                    INSERT INTO provider_health(
                      provider, last_failure_at, consecutive_failures, last_error)
                    VALUES (CAST(:p AS price_source), now(), 1, :e)
                    ON CONFLICT (provider) DO UPDATE SET
                      last_failure_at = now(),
                      consecutive_failures = provider_health.consecutive_failures + 1,
                      last_error = :e
                """),
                {"p": provider, "e": error[:500]},
            )


# ---------------------------------------------------------------------------
# Catch-up for one market
# ---------------------------------------------------------------------------


@dataclass
class CatchUpResult:
    market: str
    rows_written: int = 0
    earliest_changed: date | None = None
    instruments: int = 0
    requested: list[tuple[str, date, date]] = field(default_factory=list)
    # The run as logged (or, for a dry run, as it would have been): its
    # warnings and missing symbols, for the CLI to print.
    run: IngestRun | None = None

    def absorb(self, stored: StoreResult) -> None:
        self.rows_written += stored.written
        if stored.earliest_changed is not None and (
            self.earliest_changed is None or stored.earliest_changed < self.earliest_changed
        ):
            self.earliest_changed = stored.earliest_changed


_market_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)


async def catch_up_market(
    market: Market,
    sessions: Sessions,
    sources: HistorySources,
    *,
    now: datetime | None = None,
    start: date | None = None,
    end: date | None = None,
    uids: Iterable[str] | None = None,
    allow_amend: bool = False,
    dry_run: bool = False,
) -> CatchUpResult:
    """Bring one market's daily closes up to date. Idempotent.

    `start` overrides "first trade − 5 days" (the CLI's --from); `end`
    overrides the latest final session. Logged in ingest_runs under the
    market's job name.
    """
    now = now or datetime.now(UTC)
    today = now.astimezone(UTC).date()
    result = CatchUpResult(market)
    async with _market_locks[market]:
        async with ingest_run(MARKET_JOBS[market], sessions.raw, dry_run=dry_run) as run:
            result.run = run
            held = await held_instruments(sessions, [market], uids)
            result.instruments = len(held)
            if not held:
                return result
            # IBJA's AM rate is stored (as DELAYED) the same day, so SGB runs
            # through today's IST date; every other market through its last
            # final session.
            last_final = end or (
                now.astimezone(ZoneInfo("Asia/Kolkata")).date()
                if market == "SGB"
                else latest_final_date(market, now)
            )
            async with sessions.raw() as session:
                have = (
                    {} if allow_amend and start is not None
                    else await coverage(session, [h.instrument_id for h in held], today)
                )
            plan: dict[tuple[date, date], list[HeldInstrument]] = defaultdict(list)
            for item in held:
                need_from = start or item.first_trade - timedelta(days=BACKFILL_LEAD_DAYS)
                for window in windows_needed(need_from, last_final, have.get(item.instrument_id)):
                    if has_trading_day(market, *window):
                        plan[window].append(item)
            for window, items in sorted(plan.items()):
                run.cover(*window)
                for item in items:
                    result.requested.append((item.uid, *window))
            if not plan:
                await _market_quality(sessions, market, held, last_final, run)
                return result

            fetch = _FETCHERS[market]
            try:
                histories = await fetch(sources, sessions, plan, run, now)
            except Exception as exc:
                if not dry_run:
                    await record_health(
                        sessions, MARKET_PROVIDER[market], f"{type(exc).__name__}: {exc}"
                    )
                raise
            failed_everything = True
            for window, items in sorted(plan.items()):
                history = histories.get(window, History())
                for message in history.warnings:
                    run.warn(message)
                peer_dates = {
                    bar.trade_date for bars in history.bars.values() for bar in bars
                }
                for item in items:
                    bars = history.bars.get(item.symbol, [])
                    if bars:
                        failed_everything = False
                    reason = history.missing.get(item.symbol)
                    if reason and not bars:
                        run.symbols_missing.add(item.uid)
                        run.warn(f"{item.uid} ({item.symbol}) {window[0]}..{window[1]}: {reason}")
                    else:
                        absent = sorted(
                            d for d in peer_dates
                            if window[0] <= d <= window[1] and d not in {b.trade_date for b in bars}
                        )
                        if absent:
                            run.symbols_missing.add(item.uid)
                            run.warn(
                                f"{item.uid}: no close on {len(absent)} session(s) other "
                                f"instruments traded, from {absent[0]}"
                            )
                    splits = {
                        action.on for action in history.actions.get(item.symbol, [])
                        if action.kind == "SPLIT"
                    }
                    async with sessions.raw() as session:
                        stored = await store_bars(
                            session, item, bars, run, split_dates=splits,
                            allow_amend=allow_amend, today=today, dry_run=dry_run,
                        )
                    result.absorb(stored)
                    run.rows_upserted += stored.written
            error = None
            if failed_everything and run.symbols_missing:
                error = "; ".join(sorted(run.warnings))[:500] or "no data returned"
            if not dry_run:
                await record_health(sessions, MARKET_PROVIDER[market], error)
            await _market_quality(sessions, market, held, last_final, run)
            del run.warnings[MAX_WARNINGS:]
    return result


async def _market_quality(
    sessions: Sessions,
    market: Market,
    held: Sequence[HeldInstrument],
    last_final: date,
    run: IngestRun,
) -> None:
    """Warn about closes older than five trading days, and a non-empty DEFAULT."""
    async with sessions.raw() as session:
        result = await session.execute(
            text("""
                SELECT instrument_id, max(trade_date) AS last FROM price_daily
                 WHERE instrument_id = ANY(:ids) GROUP BY instrument_id
            """),
            {"ids": [h.instrument_id for h in held]},
        )
        latest = {row["instrument_id"]: row["last"] for row in result.mappings()}
        default_rows = await default_partition_rows(session)
    for item in held:
        last = latest.get(item.instrument_id)
        if last is not None and _trading_days_between(market, last, last_final) >= (
            STALE_AFTER_TRADING_DAYS
        ):
            run.warn(f"{item.uid}: stale, last close {last.isoformat()}")
    if default_rows:
        run.warn(DEFAULT_NOT_EMPTY.format(rows=default_rows))


def _trading_days_between(market: Market, after: date, through: date) -> int:
    count = 0
    day = after + timedelta(days=1)
    while day <= through:
        if market == "CRYPTO" or day.weekday() < 5:
            count += 1
        day += timedelta(days=1)
    return count


# ---------------------------------------------------------------------------
# Per-market fetchers: each returns one History per requested window
# ---------------------------------------------------------------------------

Plan = dict[tuple[date, date], list[HeldInstrument]]


async def _fetch_yahoo(sources, _sessions, plan: Plan, _run, _now) -> dict:
    out = {}
    for window, items in sorted(plan.items()):
        out[window] = await sources.yahoo.get_history([i.symbol for i in items], *window)
    return out


async def _fetch_crypto(sources, _sessions, plan: Plan, _run, _now) -> dict:
    out = {}
    for window, items in sorted(plan.items()):
        out[window] = await sources.coingecko.get_history([i.symbol for i in items], *window)
    return out


async def _fetch_mf(sources, _sessions, plan: Plan, _run, _now) -> dict:
    """AMFI's NAVAll (one request for every scheme) when the latest NAV is all
    a scheme needs; mfapi per scheme for anything longer."""
    out: dict[tuple[date, date], History] = {}
    latest_quotes = None
    for window, items in sorted(plan.items()):
        history = History()
        longer: list[HeldInstrument] = []
        if latest_quotes is None:
            try:
                latest_quotes = await sources.amfi_latest.get_quotes(
                    sorted({i.symbol for items_ in plan.values() for i in items_})
                )
            except Exception as exc:  # NAVAll down: mfapi can still serve it
                history.warnings.append(f"AMFI NAVAll unavailable ({type(exc).__name__}); used mfapi")
                latest_quotes = {}
        for item in items:
            quote = latest_quotes.get(item.symbol)
            nav_date = quote.as_of.date() if quote else None
            if nav_date is not None and nav_date >= window[0] and not has_trading_day(
                "MF", window[0], nav_date - timedelta(days=1)
            ):
                history.merge(navs_as_bars({item.symbol: quote}, *window))
            elif nav_date is not None and nav_date < window[0]:
                continue  # today's NAV is not out yet: nothing to fetch, nothing missing
            else:
                longer.append(item)
        if longer:
            history.merge(await sources.mfapi.get_history([i.symbol for i in longer], *window))
        out[window] = history
    return out


async def _fetch_sgb(sources, sessions: Sessions, plan: Plan, run: IngestRun, _now) -> dict:
    """IBJA's PDF (one page + one PDF) for the last ~30 days; GC=F-derived
    marks, labelled DERIVED, for anything older than the PDF covers."""
    first = min(window[0] for window in plan)
    last = max(window[1] for window in plan)
    ibja = await sources.ibja.get_history([GOLD_999], first, last)
    covered_from = ibja.covered_from.get(GOLD_999)
    if covered_from is not None and first < covered_from:
        gold = await sources.yahoo.get_history(
            [GOLD_FUTURES], first, covered_from - timedelta(days=1)
        )
        async with sessions.raw() as session:
            rates = await _usd_inr_rates(session, first, covered_from)
        marks = derive_gold_marks(gold.bars.get(GOLD_FUTURES, []), rates)
        for mark in marks:
            ibja.add(mark)
        if marks:
            run.warn(LOW_MARK_WARNING.format(first=covered_from.isoformat()))
        elif GOLD_FUTURES in gold.missing:
            run.warn(f"GC=F unavailable for SGB marks before {covered_from}: "
                     f"{gold.missing[GOLD_FUTURES]}")
    out = {}
    for window in plan:
        history = History(warnings=list(ibja.warnings))
        for bar in ibja.bars.get(GOLD_999, []):
            if window[0] <= bar.trade_date <= window[1]:
                history.add(bar)
        if GOLD_999 in ibja.missing and GOLD_999 not in history.bars:
            history.missing[GOLD_999] = ibja.missing[GOLD_999]
        out[window] = history
    return out


async def _usd_inr_rates(session: AsyncSession, first: date, last: date):
    """A lookup of USD→INR on or before each date, from fx_rates."""
    result = await session.execute(
        text("""
            SELECT as_of, rate FROM fx_rates
             WHERE base = 'USD' AND quote = 'INR' AND as_of <= :last
               AND as_of >= (SELECT COALESCE(max(as_of), :first) FROM fx_rates
                              WHERE base = 'USD' AND quote = 'INR' AND as_of <= :first)
             ORDER BY as_of
        """),
        {"first": first, "last": last},
    )
    series = [(row["as_of"], row["rate"]) for row in result.mappings()]

    def on_or_before(day: date) -> Decimal | None:
        rate = None
        for as_of, value in series:
            if as_of > day:
                break
            rate = value
        return rate

    return on_or_before


_FETCHERS = {
    "IN": _fetch_yahoo,
    "US": _fetch_yahoo,
    "MF": _fetch_mf,
    "CRYPTO": _fetch_crypto,
    "SGB": _fetch_sgb,
}


# ---------------------------------------------------------------------------
# FX
# ---------------------------------------------------------------------------


@dataclass
class FxResult:
    rows_written: int = 0
    earliest_changed: date | None = None
    run: IngestRun | None = None


async def _fx_rows_that_would_change(sessions: Sessions, params: list[dict]) -> int:
    """What the FX upsert would write: new dates, and this job's own rows
    whose rate differs. A rate entered by hand is never counted."""
    async with sessions.raw() as session:
        stored = {
            (row["base"], row["as_of"]): (row["rate"], row["source"])
            for row in (
                await session.execute(
                    text("""
                        SELECT trim(base::text) AS base, as_of, rate, source FROM fx_rates
                         WHERE quote = 'INR' AND base IN ('USD', 'AED')
                           AND as_of BETWEEN :first AND :last
                    """),
                    {
                        "first": min(r["as_of"] for r in params),
                        "last": max(r["as_of"] for r in params),
                    },
                )
            ).mappings()
        }
    count = 0
    for row in params:
        old = stored.get((row["base"], row["as_of"]))
        if old is None or (old[1] == row["source"] and old[0] != row["rate"]):
            count += 1
    return count


async def fx_needed_from(sessions: Sessions) -> date | None:
    """The earliest date any valuation needs a rate for: the first trade or
    balance anywhere, less a week so a weekend start still carries back."""
    first = await first_trades(sessions)
    candidates = list(first.values())
    async with sessions.raw() as session:
        users = (await session.execute(text("SELECT id FROM users"))).scalars().all()
    for user_id in users:
        async with sessions.scoped(user_id) as session:
            earliest = (
                await session.execute(
                    text("""
                        SELECT min(s.as_of) FROM account_snapshots s
                          JOIN accounts a ON a.id = s.account_id
                         WHERE a.user_id = :uid AND a.currency <> 'INR'
                    """),
                    {"uid": user_id},
                )
            ).scalar_one_or_none()
            if earliest is not None:
                candidates.append(earliest)
    return min(candidates) - timedelta(days=7) if candidates else None


async def catch_up_fx(
    sessions: Sessions,
    sources: HistorySources,
    *,
    aed_peg: Decimal,
    now: datetime | None = None,
    start: date | None = None,
    end: date | None = None,
    dry_run: bool = False,
) -> FxResult:
    """USD→INR from the ECB series; AED→INR = USD→INR ÷ peg, on the same dates.

    Only rows this job wrote itself are ever replaced: a rate someone
    entered by hand for a date stays.
    """
    now = now or datetime.now(UTC)
    outcome = FxResult()
    async with _market_locks["FX"]:
        async with ingest_run(FX_JOB, sessions.raw, dry_run=dry_run) as run:
            outcome.run = run
            need_from = start or await fx_needed_from(sessions)
            last = end or now.astimezone(UTC).date()
            if need_from is None:
                return outcome
            async with sessions.raw() as session:
                bounds = (
                    await session.execute(
                        text("""
                            SELECT min(as_of) AS first, max(as_of) AS last FROM fx_rates
                             WHERE base = 'USD' AND quote = 'INR' AND source = :src
                        """),
                        {"src": FX_SOURCE},
                    )
                ).mappings().one()
            held = (
                None if bounds["first"] is None or start is not None
                else Coverage(bounds["first"], bounds["last"])
            )
            windows = [w for w in windows_needed(need_from, last, held) if has_trading_day("US", *w)]
            if not windows:
                return outcome
            rates: dict[date, Decimal] = {}
            try:
                for window in windows:
                    run.cover(*window)
                    fetched = await sources.fx.get_rates(["USD"], *window)
                    rates.update(fetched.get("USD", {}))
            except Exception as exc:
                if not dry_run:
                    await record_health(sessions, "ECB", f"{type(exc).__name__}: {exc}")
                raise
            if not rates:
                run.symbols_missing.add("USD")
                run.warn(f"ECB returned no USD rate for {windows}")
            params = []
            for day, usd in sorted(rates.items()):
                params.append({"base": "USD", "as_of": day, "rate": usd, "source": FX_SOURCE})
                params.append(
                    {
                        "base": "AED",
                        "as_of": day,
                        "rate": (usd / aed_peg).quantize(Decimal("0.0000000001")),
                        "source": AED_SOURCE,
                    }
                )
            if params and not dry_run:
                async with sessions.raw() as session:
                    for row in params:
                        changed = (
                            await session.execute(
                                text("""
                                    INSERT INTO fx_rates(base, quote, as_of, rate, source)
                                    VALUES (CAST(:base AS ccy), 'INR', :as_of, :rate, :source)
                                    ON CONFLICT (base, quote, as_of) DO UPDATE
                                      SET rate = EXCLUDED.rate
                                    WHERE fx_rates.source = EXCLUDED.source
                                      AND fx_rates.rate IS DISTINCT FROM EXCLUDED.rate
                                    RETURNING as_of
                                """),
                                row,
                            )
                        ).scalar_one_or_none()
                        if changed is not None:
                            outcome.rows_written += 1
                            if outcome.earliest_changed is None or changed < outcome.earliest_changed:
                                outcome.earliest_changed = changed
            if params and dry_run:
                outcome.rows_written = await _fx_rows_that_would_change(sessions, params)
            run.rows_upserted = outcome.rows_written
            if not dry_run:
                await record_health(sessions, "ECB", None if rates else "no rates returned")
    return outcome
