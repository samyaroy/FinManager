from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from decimal import Decimal
from typing import Literal, Protocol, Sequence

PriceSource = Literal[
    "YFINANCE", "AMFI", "COINGECKO", "RBI", "ECB", "IBJA", "BROKER", "MANUAL", "DERIVED"
]
Freshness = Literal["LIVE", "DELAYED", "EOD", "DERIVED", "MANUAL"]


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


# ---------------------------------------------------------------------------
# Daily history. A separate protocol from PriceProvider: a live quote and an
# end-of-day close are different facts, and nothing that fetches history
# takes anything but market symbols and dates as input.
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class DailyBar:
    """One end-of-day close, dated by the market's own calendar, never the fetch date."""

    symbol: str
    trade_date: date
    close: Decimal
    adj_close: Decimal | None
    currency: str
    source: PriceSource
    staleness: Freshness
    # The instant the close became final, used as the latest_prices bridge timestamp.
    closed_at: datetime


@dataclass(frozen=True)
class CorporateAction:
    symbol: str
    on: date
    kind: Literal["SPLIT", "DIVIDEND"]
    detail: str


@dataclass
class History:
    bars: dict[str, list[DailyBar]] = field(default_factory=dict)
    actions: dict[str, list[CorporateAction]] = field(default_factory=dict)
    # Symbols the provider could not return anything for, with the reason.
    missing: dict[str, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    # Earliest date the provider's source covers per symbol, where that is
    # narrower than what was asked (IBJA's PDF holds about 30 days).
    covered_from: dict[str, date] = field(default_factory=dict)

    def add(self, bar: DailyBar) -> None:
        self.bars.setdefault(bar.symbol, []).append(bar)

    def merge(self, other: History) -> None:
        for symbol, bars in other.bars.items():
            self.bars.setdefault(symbol, []).extend(bars)
        for symbol, actions in other.actions.items():
            self.actions.setdefault(symbol, []).extend(actions)
        self.missing.update(other.missing)
        self.warnings.extend(other.warnings)
        self.covered_from.update(other.covered_from)


class HistoryProvider(Protocol):
    name: PriceSource

    async def get_history(self, symbols: Sequence[str], start: date, end: date) -> History: ...


class ProviderError(RuntimeError):
    def __init__(self, provider: str, message: str, last_success: datetime | None = None) -> None:
        super().__init__(message)
        self.provider = provider
        self.last_success = last_success
