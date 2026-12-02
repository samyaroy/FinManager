from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_EVEN, Decimal
from typing import Sequence
from zoneinfo import ZoneInfo

import httpx

from app.providers.base import CorporateAction, DailyBar, History, ProviderError, Quote
from app.providers.market_hours import close_instant, latest_final_date


class YahooFinanceProvider:
    name = "YFINANCE"
    endpoint = "https://query1.finance.yahoo.com/v7/finance/quote"

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client

    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]:
        if not symbols:
            return {}
        response = await self.client.get(self.endpoint, params={"symbols": ",".join(symbols)})
        if response.is_error:
            raise ProviderError(self.name, f"Yahoo returned HTTP {response.status_code}")
        output: dict[str, Quote] = {}
        for item in response.json().get("quoteResponse", {}).get("result", []):
            if item.get("regularMarketPrice") is None:
                continue
            symbol = item["symbol"]
            output[symbol] = Quote(
                symbol=symbol,
                price=Decimal(str(item["regularMarketPrice"])),
                currency=item.get("currency", "INR"),
                as_of=datetime.fromtimestamp(item["regularMarketTime"], tz=UTC),
                source=self.name,
                staleness="DELAYED",
            )
        return output


class YahooHistoryProvider:
    """Daily closes from Yahoo's v8 chart endpoint.

    The chart endpoint takes one symbol per request, so "batching" here means
    requesting a small group of symbols concurrently and sleeping between
    groups. Bars are dated in the exchange's own timezone (from the response's
    meta), so a US close carries its New York date whatever the time in India.
    `close` is unadjusted, as traded; `adj_close` is split/dividend adjusted
    and exists only for return series.
    """

    name = "YFINANCE"
    endpoint = "https://query1.finance.yahoo.com/v8/finance/chart/{symbol}"

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        group_size: int = 4,
        pause_seconds: float = 1.5,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
    ) -> None:
        self.client = client
        self.group_size = group_size
        self.pause_seconds = pause_seconds
        self.sleep = sleep
        self.now = now

    async def get_history(self, symbols: Sequence[str], start: date, end: date) -> History:
        history = History()
        ordered = list(dict.fromkeys(symbols))
        for offset in range(0, len(ordered), self.group_size):
            if offset:
                await self.sleep(self.pause_seconds)
            group = ordered[offset : offset + self.group_size]
            results = await asyncio.gather(
                *(self._symbol_with_fallback(symbol, start, end) for symbol in group)
            )
            for result in results:
                history.merge(result)
        return history

    async def _symbol_with_fallback(self, symbol: str, start: date, end: date) -> History:
        result = await self._symbol(symbol, symbol, start, end)
        # NSE first; the same company's BSE listing as a fallback. Only one
        # YFINANCE identifier can be stored per instrument, so the BSE symbol
        # is derived here rather than kept as a second row.
        if symbol in result.missing and symbol.endswith(".NS"):
            fallback = await self._symbol(symbol, symbol[:-3] + ".BO", start, end)
            if symbol not in fallback.missing:
                fallback.warnings.append(f"{symbol}: no NSE data, used BSE {symbol[:-3]}.BO")
                return fallback
        return result

    async def _symbol(self, key: str, requested: str, start: date, end: date) -> History:
        history = History()
        # Pad the window by a day each side: bar timestamps are session opens
        # in exchange time, and the exact local date is decided below.
        period1 = int(datetime.combine(start - timedelta(days=1), time(0), tzinfo=UTC).timestamp())
        period2 = int(datetime.combine(end + timedelta(days=2), time(0), tzinfo=UTC).timestamp())
        try:
            response = await self.client.get(
                self.endpoint.format(symbol=requested),
                params={
                    "period1": period1,
                    "period2": period2,
                    "interval": "1d",
                    "events": "div|split",
                    "includeAdjustedClose": "true",
                },
            )
        except httpx.HTTPError as exc:
            history.missing[key] = f"request failed: {type(exc).__name__}"
            return history
        if response.status_code == 404:
            history.missing[key] = "symbol not found"
            return history
        if response.is_error:
            history.missing[key] = f"HTTP {response.status_code}"
            return history
        chart = (response.json().get("chart") or {})
        results = chart.get("result") or []
        if not results:
            error = chart.get("error") or {}
            history.missing[key] = error.get("description") or "no data"
            return history
        parse_chart(key, results[0], start, end, self.now(), history)
        if key not in history.bars:
            history.missing.setdefault(key, "no closes in range")
        return history


def _market_of(timezone: str) -> str | None:
    return {"Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "America/New_York": "US"}.get(timezone)


def parse_chart(
    key: str, result: dict, start: date, end: date, now: datetime, history: History
) -> None:
    """Turn one chart result into bars and corporate actions (pure; tested on fixtures)."""
    meta = result.get("meta") or {}
    zone = ZoneInfo(meta.get("exchangeTimezoneName") or "UTC")
    currency = (meta.get("currency") or "INR").upper()
    places = Decimal(1).scaleb(-int(meta.get("priceHint") or 2))
    market = _market_of(meta.get("exchangeTimezoneName") or "")
    # A bar for today is a mid-session price until the market's close is final.
    final = latest_final_date(market, now) if market else end
    timestamps = result.get("timestamp") or []
    indicators = result.get("indicators") or {}
    closes = ((indicators.get("quote") or [{}])[0]).get("close") or []
    adjusted = ((indicators.get("adjclose") or [{}])[0]).get("adjclose") or []
    for index, stamp in enumerate(timestamps):
        raw = closes[index] if index < len(closes) else None
        if raw is None:
            continue  # Yahoo emits null rows for some holidays
        trade_date = datetime.fromtimestamp(stamp, tz=UTC).astimezone(zone).date()
        if trade_date < start or trade_date > end or trade_date > final:
            continue
        # Yahoo's floats carry binary noise past the instrument's tick size;
        # priceHint is the number of decimals the price is actually quoted in.
        close = Decimal(str(raw)).quantize(places, rounding=ROUND_HALF_EVEN)
        if close <= 0:
            continue
        adj_raw = adjusted[index] if index < len(adjusted) else None
        adj = (
            Decimal(str(adj_raw)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_EVEN)
            if adj_raw is not None and adj_raw > 0
            else None
        )
        closed_at = (
            close_instant(market, trade_date)
            if market
            else datetime.combine(trade_date, time(16), tzinfo=zone).astimezone(UTC)
        )
        history.add(
            DailyBar(key, trade_date, close, adj, currency, "YFINANCE", "EOD", closed_at)
        )
    events = result.get("events") or {}
    for split in (events.get("splits") or {}).values():
        on = datetime.fromtimestamp(split["date"], tz=UTC).astimezone(zone).date()
        ratio = split.get("splitRatio") or f"{split.get('numerator')}:{split.get('denominator')}"
        history.actions.setdefault(key, []).append(CorporateAction(key, on, "SPLIT", ratio))
    for dividend in (events.get("dividends") or {}).values():
        on = datetime.fromtimestamp(dividend["date"], tz=UTC).astimezone(zone).date()
        history.actions.setdefault(key, []).append(
            CorporateAction(key, on, "DIVIDEND", format(Decimal(str(dividend["amount"])), "f"))
        )
