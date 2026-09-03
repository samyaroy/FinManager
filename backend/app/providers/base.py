from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Literal, Protocol, Sequence

PriceSource = Literal["YFINANCE", "AMFI", "COINGECKO", "RBI"]
Freshness = Literal["LIVE", "DELAYED", "EOD"]


@dataclass(frozen=True)
class Quote:
    symbol: str
    price: Decimal
    currency: str
    as_of: datetime
    source: PriceSource
    staleness: Freshness


class PriceProvider(Protocol):
    name: PriceSource

    async def get_quotes(self, symbols: Sequence[str]) -> dict[str, Quote]: ...


class ProviderError(RuntimeError):
    def __init__(self, provider: str, message: str, last_success: datetime | None = None) -> None:
        super().__init__(message)
        self.provider = provider
        self.last_success = last_success
