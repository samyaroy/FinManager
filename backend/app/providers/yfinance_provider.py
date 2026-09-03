from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Sequence

import httpx

from app.providers.base import ProviderError, Quote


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
