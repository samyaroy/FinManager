from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo


def _is_open(
    now: datetime,
    timezone: str,
    opens: time,
    closes: time,
    holidays: set[date] | None = None,
) -> bool:
    local = now.astimezone(ZoneInfo(timezone))
    return (
        local.weekday() < 5
        and local.date() not in (holidays or set())
        and opens <= local.time().replace(tzinfo=None) <= closes
    )


def should_fetch(
    provider: str,
    exchange: str | None,
    now: datetime,
    holidays: set[date] | None = None,
) -> bool:
    """Return whether the provider should be polled in this scheduler tick."""
    if provider == "COINGECKO":
        return True
    if provider == "AMFI":
        local = now.astimezone(ZoneInfo("Asia/Kolkata"))
        return (
            local.weekday() < 5
            and local.date() not in (holidays or set())
            and time(21, 0) <= local.time().replace(tzinfo=None) < time(21, 15)
        )
    if provider != "YFINANCE":
        return False
    normalized = (exchange or "").upper()
    if normalized in {"NSE", "NSEI", "BSE", "BOM"}:
        return _is_open(now, "Asia/Kolkata", time(9, 15), time(15, 30), holidays)
    if normalized in {"NASDAQ", "NYSE", "NYSEARCA", "US"}:
        return _is_open(now, "America/New_York", time(9, 30), time(16, 0), holidays)
    return False


# ---------------------------------------------------------------------------
# End-of-day calendars. A close is dated by the market's own local date and
# is final some time after the bell; these say when, so a job never stores a
# mid-session bar as a close and never dates a close by the fetch date.
# ---------------------------------------------------------------------------

Market = str  # "IN" | "US" | "MF" | "CRYPTO" | "SGB"


@dataclass(frozen=True)
class MarketCalendar:
    timezone: str
    # Local time the closing price is struck, used to timestamp the close.
    closes_at: time
    # Local time after which that day's close is final and safe to store.
    final_after: time
    trades_weekends: bool = False


MARKETS: dict[Market, MarketCalendar] = {
    # NSE's close is the VWAP of the last 30 minutes, published after 15:30.
    "IN": MarketCalendar("Asia/Kolkata", time(15, 30), time(16, 0)),
    "US": MarketCalendar("America/New_York", time(16, 0), time(16, 15)),
    # NAVs are struck at the 15:30 cut-off and published by about 23:00.
    "MF": MarketCalendar("Asia/Kolkata", time(15, 30), time(23, 0)),
    # The crypto "close" for UTC date D is the price at 00:00 UTC on D+1.
    "CRYPTO": MarketCalendar("UTC", time(0, 0), time(0, 0), trades_weekends=True),
    # IBJA publishes its PM (closing) rate in the evening, IST.
    "SGB": MarketCalendar("Asia/Kolkata", time(17, 0), time(17, 30)),
}


def market_for(kind: str, exchange: str | None, country: str | None) -> Market | None:
    """Which end-of-day calendar an instrument is priced on, or None if it stays manual."""
    if kind == "SGB":
        return "SGB"
    if kind == "MUTUAL_FUND":
        return "MF"
    if kind == "CRYPTO":
        return "CRYPTO"
    normalized = (exchange or "").upper()
    if normalized in {"NSE", "NSEI", "BSE", "BOM"} or (not normalized and country == "IN"):
        return "IN"
    if normalized in {"NASDAQ", "NYSE", "NYSEARCA", "US"} or (not normalized and country == "US"):
        return "US"
    return None  # Dubai (DFM/ADX) and anything unlisted stay manual


def close_instant(market: Market, trade_date: date) -> datetime:
    """When `trade_date`'s close was struck, as an aware UTC datetime."""
    calendar = MARKETS[market]
    if market == "CRYPTO":
        return datetime.combine(trade_date + timedelta(days=1), time(0, 0), tzinfo=UTC)
    local = datetime.combine(trade_date, calendar.closes_at, tzinfo=ZoneInfo(calendar.timezone))
    return local.astimezone(UTC)


def latest_final_date(market: Market, now: datetime) -> date:
    """The latest trade date whose close is final at `now`.

    Weekends and holidays are not removed here: providers simply return no
    bar for them, which is what keeps non-trading days out of price_daily.
    """
    calendar = MARKETS[market]
    if market == "CRYPTO":
        return now.astimezone(UTC).date() - timedelta(days=1)
    local = now.astimezone(ZoneInfo(calendar.timezone))
    if local.time().replace(tzinfo=None) >= calendar.final_after:
        return local.date()
    return local.date() - timedelta(days=1)


def has_trading_day(market: Market, first: date, last: date) -> bool:
    """Whether [first, last] contains a day the market could have traded."""
    if first > last:
        return False
    if MARKETS[market].trades_weekends:
        return True
    day = first
    while day <= last:
        if day.weekday() < 5:
            return True
        day += timedelta(days=1)
    return False
