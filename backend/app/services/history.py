"""Reads behind the chart and analytics endpoints (DAILY_PRICE_HISTORY.md §4.8).

Every value here is derived on request from the ledger, price_daily and the
snapshot series; nothing is stored. The maths lives in analytics.py.
"""

from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.schemas.api import (
    AnalyticsPointDTO,
    AnalyticsSeriesDTO,
    CategoryTrendPointDTO,
    CategoryValueDTO,
    DailyPriceDTO,
    HoldingValuePointDTO,
    IngestRunDTO,
)
from app.services.analytics import (
    DAYS_PER_YEAR,
    DayFlows,
    daily_returns,
    drawdowns,
    growth_index,
    maximum_drawdown,
    rolling_volatility,
    time_weighted_return,
)
from app.services.common import CATEGORY_LABELS, money_of

# Categories made of priced holdings, by their API key. Savings, deposits and
# PPF are balances: their deposits and withdrawals are not recorded as flows,
# so a return over them would count salary as performance.
HOLDING_CATEGORIES = {
    CATEGORY_LABELS[c][0]: c
    for c in ("BONDS", "MUTUAL_FUNDS", "EQUITY_IN", "EQUITY_US", "EQUITY_AE", "CRYPTO", "OTHER")
}
MAX_RANGE_DAYS = 3660


class NotFound(LookupError):
    pass


class BadRequest(ValueError):
    pass


def check_range(first: date | None, last: date | None) -> None:
    if first and last and last < first:
        raise BadRequest("`to` is before `from`")
    if first and last and (last - first).days > MAX_RANGE_DAYS:
        raise BadRequest(f"a range is at most {MAX_RANGE_DAYS} days")


async def _instrument_id(session: AsyncSession, uid: str) -> UUID:
    found = (
        await session.execute(text("SELECT id FROM instruments WHERE uid = :uid"), {"uid": uid})
    ).scalar_one_or_none()
    if found is None:
        raise NotFound(f"no instrument {uid}")
    return found


# --- prices and holding values ------------------------------------------------------


async def instrument_prices(
    session: AsyncSession, uid: str, first: date | None, last: date | None
) -> list[DailyPriceDTO]:
    check_range(first, last)
    instrument_id = await _instrument_id(session, uid)
    result = await session.execute(
        text("""
            SELECT trade_date, close, adj_close, trim(currency::text) AS currency,
                   source::text AS source, staleness::text AS staleness
              FROM price_daily
             WHERE instrument_id = :iid
               AND (CAST(:first AS date) IS NULL OR trade_date >= :first)
               AND (CAST(:last AS date) IS NULL OR trade_date <= :last)
             ORDER BY trade_date
        """),
        {"iid": instrument_id, "first": first, "last": last},
    )
    return [
        DailyPriceDTO(
            date=r["trade_date"], close=r["close"], adj_close=r["adj_close"],
            currency=r["currency"], source=r["source"], staleness=r["staleness"],
        )
        for r in result.mappings()
    ]


async def holding_values(
    session: AsyncSession, user_id: UUID, uid: str, first: date, last: date
) -> list[HoldingValuePointDTO]:
    check_range(first, last)
    instrument_id = await _instrument_id(session, uid)
    result = await session.execute(
        text("""
            SELECT h.on_date, h.quantity, h.close, h.close_date,
                   trim(COALESCE(h.price_currency, i.currency)::text) AS currency,
                   h.staleness::text AS staleness, h.fx_rate, h.value_inr, h.cost_basis_inr,
                   h.missing_price, h.missing_fx, h.stale_price
              FROM holding_value_daily(:uid, :first, :last) h
              JOIN instruments i ON i.id = h.instrument_id
             WHERE h.instrument_id = :iid
             ORDER BY h.on_date
        """),
        {"uid": user_id, "first": first, "last": last, "iid": instrument_id},
    )
    return [
        HoldingValuePointDTO(
            date=r["on_date"], quantity=r["quantity"], close=r["close"],
            close_date=r["close_date"], currency=r["currency"], staleness=r["staleness"],
            fx_rate=r["fx_rate"], value_inr=r["value_inr"], cost_basis_inr=r["cost_basis_inr"],
            missing_price=r["missing_price"], missing_fx=r["missing_fx"],
            stale_price=r["stale_price"],
        )
        for r in result.mappings()
    ]


# --- net worth by category -----------------------------------------------------------


async def category_trend(
    session: AsyncSession, first: date | None, last: date | None
) -> list[CategoryTrendPointDTO]:
    check_range(first, last)
    result = await session.execute(
        text("""
            SELECT s.as_of, s.total, trim(s.currency::text) AS currency,
                   l.category::text AS category, l.value
              FROM networth_snapshots s
              LEFT JOIN networth_snapshot_lines l
                ON l.user_id = s.user_id AND l.as_of = s.as_of
             WHERE (CAST(:first AS date) IS NULL OR s.as_of >= :first)
               AND (CAST(:last AS date) IS NULL OR s.as_of <= :last)
             ORDER BY s.as_of, l.category
        """),
        {"first": first, "last": last},
    )
    points: dict[date, CategoryTrendPointDTO] = {}
    for r in result.mappings():
        point = points.get(r["as_of"])
        if point is None:
            point = points[r["as_of"]] = CategoryTrendPointDTO(
                date=r["as_of"], total=money_of(r["total"], r["currency"]), categories=[]
            )
        if r["category"] is not None:
            key, label = CATEGORY_LABELS.get(r["category"], (r["category"].lower(), r["category"]))
            point.categories.append(
                CategoryValueDTO(key=key, label=label, value=money_of(r["value"], r["currency"]))
            )
    return list(points.values())


# --- analytics ----------------------------------------------------------------------


@dataclass
class _Scope:
    instrument_ids: list[UUID]
    warnings: list[str] = field(default_factory=list)


async def _scope(
    session: AsyncSession, user_id: UUID, scope: str, key: str | None
) -> _Scope:
    if scope == "instrument":
        if not key:
            raise BadRequest("scope=instrument needs `uid`")
        return _Scope([await _instrument_id(session, key)])
    if scope == "category":
        if key not in HOLDING_CATEGORIES:
            raise BadRequest(
                f"scope=category needs `category`, one of {', '.join(sorted(HOLDING_CATEGORIES))}"
            )
    held = (
        await session.execute(
            text("""
                SELECT i.id, i.uid,
                       EXISTS (SELECT 1 FROM price_daily p WHERE p.instrument_id = i.id) AS priced
                  FROM instruments i
                 WHERE i.id IN (SELECT DISTINCT instrument_id FROM transactions
                                 WHERE user_id = :uid AND instrument_id IS NOT NULL)
                   AND (CAST(:category AS text) IS NULL
                        OR instrument_category(i.kind, i.country)::text = :category)
                 ORDER BY i.uid
            """),
            {"uid": user_id, "category": HOLDING_CATEGORIES.get(key) if scope == "category" else None},
        )
    ).mappings().all()
    unpriced = [r["uid"] for r in held if not r["priced"]]
    warnings = (
        [f"not priced daily, so left out: {', '.join(unpriced)}"] if unpriced else []
    )
    return _Scope([r["id"] for r in held if r["priced"]], warnings)


async def _values(
    session: AsyncSession, user_id: UUID, ids: list[UUID], first: date, last: date
) -> list[tuple[date, Decimal | None]]:
    """The scope's value on every calendar date; None where a price or rate is missing."""
    result = await session.execute(
        text("""
            SELECT on_date, sum(value_inr) AS value,
                   bool_or(missing_price OR missing_fx) AS incomplete
              FROM holding_value_daily(:uid, :first, :last)
             WHERE instrument_id = ANY(:ids)
             GROUP BY on_date
        """),
        {"uid": user_id, "first": first, "last": last, "ids": ids},
    )
    by_day = {r["on_date"]: (None if r["incomplete"] else r["value"]) for r in result.mappings()}
    out, day = [], first
    while day <= last:
        # A date with no rows holds nothing (before the first buy, after a full sale).
        out.append((day, by_day.get(day, Decimal(0))))
        day += timedelta(days=1)
    return out


async def _flows(
    session: AsyncSession, ids: list[UUID], first: date, last: date
) -> tuple[dict[date, DayFlows], set[date]]:
    """Money into (+) or out of (−) the scope per date, in INR at that date's rate.

    A purchase is an inflow of what was paid; a sale or a dividend paid out
    is an outflow. A transfer moves value at its price, or the close that
    day. Bonus and split rows move no money. Reversed rows never happened.
    Flows are netted per instrument first, so a transfer between two brokers
    on one day cancels out.
    """
    result = await session.execute(
        text("""
            SELECT t.trade_date, t.instrument_id,
                   sum(CASE
                         WHEN t.txn_type IN ('TRANSFER_IN', 'TRANSFER_OUT') THEN
                           t.quantity * COALESCE(t.price, (
                             SELECT p.close FROM price_daily p
                              WHERE p.instrument_id = t.instrument_id
                                AND p.trade_date <= t.trade_date
                              ORDER BY p.trade_date DESC LIMIT 1))
                         ELSE -t.cash_delta
                       END * fx_rate_at(t.currency, 'INR', t.trade_date)) AS flow
              FROM transactions t
             WHERE t.instrument_id = ANY(:ids)
               AND t.trade_date BETWEEN :first AND :last
               AND t.txn_type NOT IN ('REVERSAL', 'BONUS', 'SPLIT')
               AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.reverses_id = t.id)
             GROUP BY t.trade_date, t.instrument_id
        """),
        {"ids": ids, "first": first, "last": last},
    )
    inflow: dict[date, Decimal] = defaultdict(Decimal)
    outflow: dict[date, Decimal] = defaultdict(Decimal)
    unknown: set[date] = set()
    for r in result.mappings():
        if r["flow"] is None:
            unknown.add(r["trade_date"])
        elif r["flow"] > 0:
            inflow[r["trade_date"]] += r["flow"]
        else:
            outflow[r["trade_date"]] += r["flow"]
    days = set(inflow) | set(outflow)
    return {d: DayFlows(inflow.get(d, Decimal(0)), outflow.get(d, Decimal(0))) for d in days}, unknown


async def analytics_series(
    session: AsyncSession,
    user_id: UUID,
    scope: str,
    key: str | None,
    first: date,
    last: date,
) -> AnalyticsSeriesDTO:
    check_range(first, last)
    selected = await _scope(session, user_id, scope, key)
    warnings = list(selected.warnings)
    values: list[tuple[date, Decimal | None]] = []
    flows: dict[date, DayFlows] = {}
    if selected.instrument_ids:
        # One day before the window, so its first date has a return too.
        before = first - timedelta(days=1)
        values = await _values(session, user_id, selected.instrument_ids, before, last)
        flows, unknown = await _flows(session, selected.instrument_ids, before, last)
        if unknown:
            warnings.append(
                f"{len(unknown)} date(s) have a flow with no FX rate and are left out, "
                f"from {min(unknown)}"
            )
            values = [(d, None if d in unknown else v) for d, v in values]
    gaps = [d for d, v in values[1:] if v is None]
    if gaps:
        warnings.append(
            f"{len(gaps)} date(s) lack a price or rate for some holding, from {gaps[0]}; "
            "the next valued date's return spans each gap"
        )

    returns = daily_returns(values, flows)[1:]
    values = values[1:]
    index = growth_index([r for _d, r in returns])
    falls = drawdowns(index)
    vol30 = rolling_volatility(returns, 30)
    vol90 = rolling_volatility(returns, 90)
    known = [r for _d, r in returns if r is not None]
    zero = Decimal(0)
    points = [
        AnalyticsPointDTO(
            date=day,
            value=money_of(value) if value is not None else None,
            net_flow=money_of(
                flows[day].inflow + flows[day].outflow if day in flows else zero
            ),
            daily_return=r,
            growth=g,
            drawdown=dd,
            volatility_30d=v30,
            volatility_90d=v90,
        )
        for (day, value), (_d, r), g, dd, v30, v90 in zip(
            values, returns, index, falls, vol30, vol90, strict=True
        )
    ]
    return AnalyticsSeriesDTO(
        scope=scope,
        key=key,
        start_date=first,
        end_date=last,
        twrr=time_weighted_return(known) if known else None,
        max_drawdown=maximum_drawdown([Decimal(1)] + [g for g in index if g is not None])
        if known
        else None,
        volatility_30d=next((v for v in reversed(vol30) if v is not None), None),
        volatility_90d=next((v for v in reversed(vol90) if v is not None), None),
        days_per_year=DAYS_PER_YEAR,
        points=points,
        warnings=warnings,
    )


# --- run log ------------------------------------------------------------------------


async def ingest_runs(
    session: AsyncSession, limit: int, job: str | None
) -> list[IngestRunDTO]:
    result = await session.execute(
        text("""
            SELECT id, job, started_at, finished_at, status::text AS status,
                   lower(target_dates) AS first_date, upper(target_dates) - 1 AS last_date,
                   rows_upserted, symbols_missing, warnings, error
              FROM ingest_runs
             WHERE CAST(:job AS text) IS NULL OR job = :job
             ORDER BY started_at DESC
             LIMIT :limit
        """),
        {"job": job, "limit": limit},
    )
    return [
        IngestRunDTO(
            id=r["id"], job=r["job"], started_at=r["started_at"], finished_at=r["finished_at"],
            status=r["status"], first_date=r["first_date"], last_date=r["last_date"],
            rows_upserted=r["rows_upserted"], symbols_missing=list(r["symbols_missing"] or []),
            warnings=list(r["warnings"] or []), error=r["error"],
        )
        for r in result.mappings()
    ]
