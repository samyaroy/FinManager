from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal
from typing import Sequence

import httpx

from app.providers.base import ProviderError, Quote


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
