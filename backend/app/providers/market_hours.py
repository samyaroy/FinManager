from __future__ import annotations

from datetime import date, datetime, time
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
