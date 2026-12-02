from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable
from datetime import UTC, date, datetime
from decimal import Decimal, InvalidOperation
from typing import Sequence

import httpx

from app.providers.base import DailyBar, History, ProviderError, Quote
from app.providers.market_hours import close_instant


class AmfiProvider:
    name = "AMFI"
    endpoint = "https://www.amfiindia.com/spages/NAVAll.txt"

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client

    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]:
        wanted = set(symbols)
        if not wanted:
            return {}
        response = await self.client.get(self.endpoint)
        if response.is_error:
            raise ProviderError(self.name, f"AMFI returned HTTP {response.status_code}")
        output: dict[str, Quote] = {}
        for line in response.text.splitlines():
            parts = line.split(";")
            if len(parts) < 6 or parts[0] not in wanted:
                continue
            try:
                nav = Decimal(parts[4])
                observed = datetime.strptime(parts[5], "%d-%b-%Y").replace(tzinfo=UTC)
            except (InvalidOperation, ValueError):
                continue
            output[parts[0]] = Quote(parts[0], nav, "INR", observed, self.name, "EOD")
        return output


def navs_as_bars(quotes: dict[str, Quote], start: date, end: date) -> History:
    """AMFI's NAVAll file, as daily bars dated by the NAV's own date.

    One request covers every scheme, so the daily job uses this whenever the
    latest NAV is all a scheme needs; mfapi is for longer gaps.
    """
    history = History()
    for code, quote in quotes.items():
        nav_date = quote.as_of.date()
        if start <= nav_date <= end and quote.price > 0:
            history.add(
                DailyBar(
                    code,
                    nav_date,
                    quote.price,
                    None,
                    "INR",
                    "AMFI",
                    "EOD",
                    close_instant("MF", nav_date),
                )
            )
    return history


class MfApiHistoryProvider:
    """Full NAV history per scheme from api.mfapi.in (AMFI data; no key).

    One request per scheme, about one per second. Dates are the NAV's own
    date (dd-mm-yyyy in the payload), never the fetch date.
    """

    name = "AMFI"
    endpoint = "https://api.mfapi.in/mf/{code}"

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

    async def get_history(self, symbols: Sequence[str], start: date, end: date) -> History:
        history = History()
        for index, code in enumerate(dict.fromkeys(symbols)):
            if index:
                await self.sleep(self.pause_seconds)
            try:
                response = await self.client.get(self.endpoint.format(code=code))
            except httpx.HTTPError as exc:
                history.missing[code] = f"request failed: {type(exc).__name__}"
                continue
            if response.is_error:
                history.missing[code] = f"HTTP {response.status_code}"
                continue
            parse_mfapi(code, response.json(), start, end, history)
            if code not in history.bars:
                history.missing.setdefault(code, "no NAVs in range")
        return history


def parse_mfapi(code: str, body: dict, start: date, end: date, history: History) -> None:
    for row in body.get("data") or []:
        try:
            nav_date = datetime.strptime(row["date"], "%d-%m-%Y").date()
            nav = Decimal(str(row["nav"]))
        except (KeyError, ValueError, InvalidOperation):
            continue
        if nav <= 0 or not start <= nav_date <= end:
            continue
        history.add(
            DailyBar(code, nav_date, nav, None, "INR", "AMFI", "EOD", close_instant("MF", nav_date))
        )
