from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, time, timedelta
from decimal import ROUND_HALF_EVEN, Decimal
from typing import Sequence

import httpx

from app.providers.base import DailyBar, History, ProviderError, Quote
from app.providers.market_hours import close_instant


class CoinGeckoProvider:
    name = "COINGECKO"
    endpoint = "https://api.coingecko.com/api/v3/simple/price"

    def __init__(self, client: httpx.AsyncClient, api_key: str | None = None) -> None:
        self.client = client
        self.api_key = api_key

    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]:
        if not symbols:
            return {}
        headers = {"x-cg-demo-api-key": self.api_key} if self.api_key else None
        response = await self.client.get(
            self.endpoint,
            params={
                "ids": ",".join(symbols),
                "vs_currencies": "inr",
                "include_last_updated_at": "true",
            },
            headers=headers,
        )
        if response.is_error:
            raise ProviderError(self.name, f"CoinGecko returned HTTP {response.status_code}")
        output: dict[str, Quote] = {}
        for symbol, item in response.json().items():
            if "inr" not in item:
                continue
            observed = datetime.fromtimestamp(item.get("last_updated_at", 0), tz=UTC)
            output[symbol] = Quote(
                symbol, Decimal(str(item["inr"])), "INR", observed, self.name, "LIVE"
            )
        return output


# The CoinGecko Demo (and keyless public) plan serves at most the last 365
# days of history; asking further back is a 401. Requests are clamped to this
# and the shortfall is reported as a warning, not silently dropped.
DEMO_HISTORY_DAYS = 365


class CoinGeckoHistoryProvider:
    """Daily crypto closes: the price at 00:00 UTC that ends each UTC date.

    `market_chart/range` takes one coin per request. Its granularity depends on
    the span (5-minutely under a day, hourly up to 90 days, daily beyond), so
    each UTC midnight takes the nearest point within half an hour of it.
    """

    name = "COINGECKO"
    endpoint = "https://api.coingecko.com/api/v3/coins/{coin}/market_chart/range"

    def __init__(
        self,
        client: httpx.AsyncClient,
        api_key: str | None = None,
        *,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
        now: Callable[[], datetime] = lambda: datetime.now(UTC),
        pause_seconds: float | None = None,
    ) -> None:
        self.client = client
        self.api_key = api_key
        self.sleep = sleep
        self.now = now
        # Demo key: 30 calls/min. Keyless public tier: as low as 5/min.
        self.pause_seconds = pause_seconds if pause_seconds is not None else (
            2.5 if api_key else 13.0
        )

    async def get_history(self, symbols: Sequence[str], start: date, end: date) -> History:
        history = History()
        earliest = self.now().astimezone(UTC).date() - timedelta(days=DEMO_HISTORY_DAYS - 1)
        if start < earliest:
            history.warnings.append(
                f"CoinGecko's free plan serves only the last {DEMO_HISTORY_DAYS} days: "
                f"crypto closes before {earliest.isoformat()} were not fetched"
            )
            start = earliest
        if start > end:
            return history
        headers = {"x-cg-demo-api-key": self.api_key} if self.api_key else None
        params = {
            "vs_currency": "inr",
            # The close of `start` is the point at 00:00 UTC the next day.
            "from": int((_midnight(start + timedelta(days=1)) - timedelta(hours=1)).timestamp()),
            "to": int((_midnight(end + timedelta(days=1)) + timedelta(hours=1)).timestamp()),
        }
        for index, coin in enumerate(dict.fromkeys(symbols)):
            if index:
                await self.sleep(self.pause_seconds)
            try:
                response = await self.client.get(
                    self.endpoint.format(coin=coin), params=params, headers=headers
                )
            except httpx.HTTPError as exc:
                history.missing[coin] = f"request failed: {type(exc).__name__}"
                continue
            if response.is_error:
                history.missing[coin] = f"HTTP {response.status_code}"
                continue
            parse_market_chart(coin, response.json(), start, end, history)
            if coin not in history.bars:
                history.missing.setdefault(coin, "no closes in range")
        return history


def _midnight(day: date) -> datetime:
    return datetime.combine(day, time(0), tzinfo=UTC)


def parse_market_chart(coin: str, body: dict, start: date, end: date, history: History) -> None:
    nearest: dict[date, tuple[float, Decimal]] = {}
    for stamp_ms, price in body.get("prices") or []:
        if price is None:
            continue
        stamp = stamp_ms / 1000
        boundary = round(stamp / 86400) * 86400
        distance = abs(stamp - boundary)
        if distance > 1800:
            continue  # not near a UTC midnight
        trade_date = datetime.fromtimestamp(boundary, tz=UTC).date() - timedelta(days=1)
        if not start <= trade_date <= end:
            continue
        value = Decimal(str(price)).quantize(Decimal("0.000001"), rounding=ROUND_HALF_EVEN)
        if value > 0 and (trade_date not in nearest or distance < nearest[trade_date][0]):
            nearest[trade_date] = (distance, value)
    for trade_date in sorted(nearest):
        history.add(
            DailyBar(
                coin,
                trade_date,
                nearest[trade_date][1],
                None,
                "INR",
                "COINGECKO",
                "EOD",
                close_instant("CRYPTO", trade_date),
            )
        )
