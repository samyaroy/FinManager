from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Sequence

import httpx

from app.providers.base import ProviderError, Quote


class FxProvider:
    """Frankfurter/ECB reference rates represented as INR per foreign unit."""

    name = "RBI"
    endpoint = "https://api.frankfurter.app/latest"

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client

    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]:
        wanted = {symbol for symbol in symbols if symbol != "INR"}
        if not wanted:
            return {}
        response = await self.client.get(
            self.endpoint, params={"from": "INR", "to": ",".join(sorted(wanted))}
        )
        if response.is_error:
            raise ProviderError(self.name, f"FX provider returned HTTP {response.status_code}")
        body = response.json()
        observed = datetime.fromisoformat(body["date"]).replace(tzinfo=UTC)
        output: dict[str, Quote] = {}
        for currency, per_inr in body.get("rates", {}).items():
            rate = Decimal(1) / Decimal(str(per_inr))
            output[currency] = Quote(currency, rate, "INR", observed, self.name, "EOD")
        return output


class FxHistoryProvider:
    """ECB reference rates over a date range, as INR per one foreign unit.

    Asks Frankfurter for USD→INR directly rather than inverting INR→USD: the
    reciprocal of a rate rounded to five significant figures loses precision a
    valuation should not. ECB publishes no AED rate at all; AED is derived from
    the USD peg by the caller.
    """

    name = "ECB"
    endpoint = "https://api.frankfurter.app/{start}..{end}"
    chunk_days = 366

    def __init__(
        self,
        client: httpx.AsyncClient,
        *,
        pause_seconds: float = 1.0,
        sleep: Callable[[float], Awaitable[None]] = asyncio.sleep,
    ) -> None:
        self.client = client
        self.pause_seconds = pause_seconds
        self.sleep = sleep

    async def get_rates(
        self, currencies: Sequence[str], start: date, end: date
    ) -> dict[str, dict[date, Decimal]]:
        output: dict[str, dict[date, Decimal]] = {}
        for currency in dict.fromkeys(currencies):
            if currency == "INR":
                continue
            chunk_start = start
            first = True
            while chunk_start <= end:
                chunk_end = min(end, chunk_start + timedelta(days=self.chunk_days - 1))
                if not first:
                    await self.sleep(self.pause_seconds)
                first = False
                response = await self.client.get(
                    self.endpoint.format(start=chunk_start.isoformat(), end=chunk_end.isoformat()),
                    params={"from": currency, "to": "INR"},
                )
                if response.status_code == 404:
                    break  # no publication days in this window (e.g. a holiday weekend)
                if response.is_error:
                    raise ProviderError(
                        self.name, f"FX provider returned HTTP {response.status_code}"
                    )
                output.setdefault(currency, {}).update(
                    parse_timeseries(response.json(), start, end)
                )
                chunk_start = chunk_end + timedelta(days=1)
        return output


def parse_timeseries(body: dict, start: date, end: date) -> dict[date, Decimal]:
    rates: dict[date, Decimal] = {}
    for day, values in (body.get("rates") or {}).items():
        on = date.fromisoformat(day)
        inr = (values or {}).get("INR")
        if inr is None or not start <= on <= end:
            continue
        rate = Decimal(str(inr))
        if rate > 0:
            rates[on] = rate
    return rates
