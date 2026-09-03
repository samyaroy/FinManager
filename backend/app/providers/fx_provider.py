from __future__ import annotations

from datetime import UTC, datetime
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
