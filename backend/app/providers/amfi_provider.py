from __future__ import annotations

from datetime import UTC, datetime
from decimal import Decimal, InvalidOperation
from typing import Sequence

import httpx

from app.providers.base import ProviderError, Quote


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
