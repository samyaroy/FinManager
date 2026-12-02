"""Synthetic portfolios and scripted providers for the price-history tests.

Every name, symbol and number here is invented. The repo is public: no real
holding, account number or personal detail belongs in a fixture.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import text

from app.core.deps import CurrentUser
from app.db.session import Sessions
from app.providers.base import DailyBar, History, Quote
from app.providers.market_hours import close_instant
from app.schemas.api import NewTransactionInput
from app.services.ledger import post_transaction
from app.services.price_history import HistorySources


@dataclass
class Portfolio:
    user_id: UUID
    account_label: str
    instruments: dict[str, UUID] = field(default_factory=dict)


async def make_user(sessions: Sessions, label: str = "Test broker") -> Portfolio:
    user_id = uuid4()
    institution_id = uuid4()
    async with sessions.raw() as session:
        await session.execute(
            text("INSERT INTO users(id, email, password_hash) VALUES (:id, :email, 'x')"),
            {"id": user_id, "email": f"{user_id}@example.test"},
        )
        await session.execute(
            text("""INSERT INTO institutions(id, name, platform_kind)
                    VALUES (:id, :name, 'DEMAT_BROKER')"""),
            {"id": institution_id, "name": f"Institution {institution_id}"},
        )
    async with sessions.scoped(user_id) as session:
        await session.execute(
            text("""
                INSERT INTO accounts(user_id, institution_id, kind, label, currency,
                                     depository, holder, opened_on)
                VALUES (:uid, :inst, 'DEMAT', :label, 'INR', 'CDSL', 'FIRST', '2020-01-01')
            """),
            {"uid": user_id, "inst": institution_id, "label": label},
        )
    return Portfolio(user_id, label)


async def make_instrument(
    sessions: Sessions,
    *,
    uid: str,
    kind: str = "EQUITY",
    legal_form: str = "NONE",
    currency: str = "INR",
    exchange: str | None = "NSE",
    country: str | None = "IN",
    provider: str | None = "YFINANCE",
    symbol: str | None = None,
) -> UUID:
    instrument_id = uuid4()
    async with sessions.raw() as session:
        await session.execute(
            text("""
                INSERT INTO instruments(id, uid, kind, legal_form, name, currency, exchange, country)
                VALUES (:id, :uid, CAST(:kind AS instrument_kind), CAST(:legal AS legal_form),
                        :name, :currency, :exchange, :country)
            """),
            {
                "id": instrument_id, "uid": uid, "kind": kind, "legal": legal_form,
                "name": f"Synthetic {uid}", "currency": currency, "exchange": exchange,
                "country": country,
            },
        )
        if provider and symbol:
            await session.execute(
                text("""INSERT INTO instrument_identifiers(instrument_id, provider, external_id)
                        VALUES (:id, CAST(:p AS price_source), :s)"""),
                {"id": instrument_id, "p": provider, "s": symbol},
            )
    return instrument_id


async def trade(
    sessions: Sessions,
    portfolio: Portfolio,
    uid: str,
    on: date,
    quantity: str,
    amount: str,
    kind: str = "buy",
) -> UUID:
    async with sessions.scoped(portfolio.user_id) as session:
        return await post_transaction(
            session,
            CurrentUser(portfolio.user_id, "t@example.test", "INR"),
            NewTransactionInput(
                date=on, kind=kind, instrument=uid, broker=portfolio.account_label,
                quantity=Decimal(quantity), amount=Decimal(amount), category_key="test",
            ),
        )


async def add_fx(sessions: Sessions, base: str, on: date, rate: str) -> None:
    async with sessions.raw() as session:
        await session.execute(
            text("""INSERT INTO fx_rates(base, quote, as_of, rate, source)
                    VALUES (CAST(:b AS ccy), 'INR', :on, :rate, 'test')"""),
            {"b": base, "on": on, "rate": Decimal(rate)},
        )


def weekdays(first: date, last: date) -> list[date]:
    days, day = [], first
    while day <= last:
        if day.weekday() < 5:
            days.append(day)
        day += timedelta(days=1)
    return days


def bar(symbol: str, day: date, close: str, market: str = "IN", **kw) -> DailyBar:
    return DailyBar(
        symbol=symbol,
        trade_date=day,
        close=Decimal(close),
        adj_close=kw.get("adj_close"),
        currency=kw.get("currency", "INR"),
        source=kw.get("source", "YFINANCE"),
        staleness=kw.get("staleness", "EOD"),
        closed_at=close_instant(market, day),
    )


class ScriptedHistory:
    """A HistoryProvider over a fixed table of closes, recording every request.

    Like the real providers it returns only the days in the table (trading
    days), only inside the requested window, and reports a symbol it has no
    rows for as missing.
    """

    def __init__(self, closes: dict[str, dict[date, Decimal]], market: str = "IN",
                 currency: str = "INR", source: str = "YFINANCE",
                 holidays: Sequence[date] = ()) -> None:
        self.closes = closes
        self.market = market
        self.currency = currency
        self.source = source
        self.holidays = set(holidays)
        self.calls: list[tuple[tuple[str, ...], date, date]] = []

    async def get_history(self, symbols, start, end) -> History:
        self.calls.append((tuple(symbols), start, end))
        history = History()
        for symbol in symbols:
            series = self.closes.get(symbol)
            if series is None:
                history.missing[symbol] = "symbol not found"
                continue
            for day, close in sorted(series.items()):
                if start <= day <= end and day not in self.holidays:
                    history.add(
                        DailyBar(symbol, day, close, None, self.currency, self.source, "EOD",
                                 close_instant(self.market, day))
                    )
            if symbol not in history.bars:
                history.missing[symbol] = "no closes in range"
        return history


class NoQuotes:
    async def get_quotes(self, symbols) -> dict[str, Quote]:
        return {}


class ScriptedFx:
    def __init__(self, usd: dict[date, Decimal]) -> None:
        self.usd = usd
        self.calls: list[tuple[date, date]] = []

    async def get_rates(self, currencies, start, end):
        self.calls.append((start, end))
        return {"USD": {d: r for d, r in self.usd.items() if start <= d <= end}}


def sources(**overrides) -> HistorySources:
    empty = ScriptedHistory({})
    return HistorySources(
        yahoo=overrides.get("yahoo", empty),
        mfapi=overrides.get("mfapi", empty),
        coingecko=overrides.get("coingecko", empty),
        ibja=overrides.get("ibja", empty),
        amfi_latest=overrides.get("amfi_latest", NoQuotes()),
        fx=overrides.get("fx", ScriptedFx({})),
    )


def at_ist(day: date, hour: int, minute: int = 0) -> datetime:
    """An aware instant at a wall-clock time in India."""
    from zoneinfo import ZoneInfo

    return datetime(day.year, day.month, day.day, hour, minute,
                    tzinfo=ZoneInfo("Asia/Kolkata")).astimezone(UTC)
