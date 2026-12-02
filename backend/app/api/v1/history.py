"""Price history, holding values and analytics (DAILY_PRICE_HISTORY.md §4.8).

All of these are read-only and derived on request: nothing here stores a
value. `from` and `to` are inclusive calendar dates.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.deps import CurrentUser, get_current_user, get_session
from app.schemas.api import (
    AnalyticsSeriesDTO,
    CategoryTrendPointDTO,
    DailyPriceDTO,
    HoldingValuePointDTO,
    IngestRunDTO,
)
from app.services import history
from app.services.history import BadRequest, NotFound

router = APIRouter()

FROM = Query(None, alias="from", description="First date, inclusive (YYYY-MM-DD)")
TO = Query(None, alias="to", description="Last date, inclusive (YYYY-MM-DD)")


def _today() -> date:
    return datetime.now(ZoneInfo(get_settings().market_tz)).date()


def _http(exc: Exception) -> HTTPException:
    return HTTPException(status_code=404 if isinstance(exc, NotFound) else 422, detail=str(exc))


@router.get(
    "/instruments/{uid}/prices", response_model=list[DailyPriceDTO], tags=["price history"]
)
async def get_instrument_prices(
    uid: str,
    first: date | None = FROM,
    last: date | None = TO,
    session: AsyncSession = Depends(get_session),
):
    """One close per trading day, as stored: no forward-fill, no weekend rows."""
    try:
        return await history.instrument_prices(session, uid, first, last)
    except (NotFound, BadRequest) as exc:
        raise _http(exc) from exc


@router.get(
    "/holdings/{uid}/value", response_model=list[HoldingValuePointDTO], tags=["price history"]
)
async def get_holding_value(
    uid: str,
    first: date | None = FROM,
    last: date | None = TO,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Quantity × last close on or before each date × that date's FX rate.

    Defaults to the last 365 days. A date with no close is flagged
    (`missingPrice`) and has no value: it is never shown as zero.
    """
    last = last or _today()
    first = first or last - timedelta(days=365)
    try:
        return await history.holding_values(session, user.id, uid, first, last)
    except (NotFound, BadRequest) as exc:
        raise _http(exc) from exc


@router.get(
    "/networth/trend/categories",
    response_model=list[CategoryTrendPointDTO],
    tags=["net worth"],
)
async def get_trend_by_category(
    first: date | None = FROM,
    last: date | None = TO,
    session: AsyncSession = Depends(get_session),
):
    """The daily net-worth series split by category, from the stored snapshots."""
    try:
        return await history.category_trend(session, first, last)
    except BadRequest as exc:
        raise _http(exc) from exc


@router.get("/analytics/series", response_model=AnalyticsSeriesDTO, tags=["analytics"])
async def get_analytics_series(
    scope: Literal["total", "category", "instrument"] = "total",
    category: str | None = Query(None, description="With scope=category, e.g. equity-indian"),
    uid: str | None = Query(None, description="With scope=instrument"),
    first: date | None = FROM,
    last: date | None = TO,
    user: CurrentUser = Depends(get_current_user),
    session: AsyncSession = Depends(get_session),
):
    """Daily returns net of purchases and sales, time-weighted return, drawdown
    and rolling 30/90-day volatility over priced holdings.

    `total` is every priced holding. Balances (savings, deposits, PPF) are
    left out: their deposits and withdrawals are not recorded as flows, so a
    return over them would count salary as performance. Ratios are decimal
    fractions; volatility is annualised with √365, one point per calendar day.
    Defaults to the 365 days up to yesterday.
    """
    last = last or _today() - timedelta(days=1)
    first = first or last - timedelta(days=364)
    key = category if scope == "category" else uid if scope == "instrument" else None
    try:
        return await history.analytics_series(session, user.id, scope, key, first, last)
    except (NotFound, BadRequest) as exc:
        raise _http(exc) from exc


@router.get("/ingest/runs", response_model=list[IngestRunDTO], tags=["price history"])
async def get_ingest_runs(
    limit: int = Query(50, ge=1, le=500),
    job: str | None = Query(None, description="Only this job, e.g. eod-in"),
    session: AsyncSession = Depends(get_session),
):
    """The price jobs' run log, newest first: what ran, what it covered, what was missing."""
    return await history.ingest_runs(session, limit, job)
