from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal

from app.schemas.api import MoneyDTO, money

ZERO = Decimal(0)

CATEGORY_LABELS = {
    "SAVINGS": ("savings", "Savings"),
    "DEPOSITS": ("deposits", "Deposits"),
    "BONDS": ("bonds", "Bonds & SGB"),
    "PPF": ("ppf", "PPF"),
    "MUTUAL_FUNDS": ("mutual-funds", "Mutual funds"),
    "EQUITY_IN": ("equity-indian", "Indian stocks"),
    "EQUITY_US": ("equity-us", "US stocks"),
    "EQUITY_AE": ("equity-dubai", "Dubai stocks"),
    "CRYPTO": ("crypto", "Crypto"),
    "OTHER": ("others", "Other assets"),
}


def decimal(value: object | None) -> Decimal:
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value
    return Decimal(str(value))


def money_of(value: object | None, currency: str = "INR") -> MoneyDTO:
    return money(decimal(value), currency.strip())


def percentage(numerator: Decimal, denominator: Decimal) -> float:
    if denominator == 0:
        return 0.0
    return float((numerator / denominator) * Decimal(100))


def iso_now() -> datetime:
    return datetime.now(UTC)


def category_for_instrument(kind: str, country: str | None) -> str:
    if kind == "CRYPTO":
        return "crypto"
    if kind in {"BOND", "SGB"}:
        return "bonds"
    if kind == "MUTUAL_FUND":
        return "mutual-funds"
    if country == "US":
        return "equity-us"
    if country == "AE":
        return "equity-dubai"
    return "equity-indian"


def instrument_traits(kind: str, legal_form: str) -> tuple[str, str]:
    if kind == "CRYPTO":
        return "crypto", "crypto_token"
    if kind == "SGB":
        return "gold", "sovereign_gold_bond"
    if kind == "BOND":
        return "debt", "bond"
    if kind == "MUTUAL_FUND":
        return "equity", "mutual_fund"
    if kind == "CASH":
        return "cash", "other"
    if legal_form == "MF_SCHEME":
        return "equity", "mutual_fund"
    return "equity", "listed_equity"


def isin_status(isin: str | None, kind: str) -> str:
    if isin:
        return "valid"
    return "not_applicable" if kind == "CRYPTO" else "unresolved"


def financial_year_bounds(fy: str) -> tuple[date, date]:
    start_year = int(fy.split("-", 1)[0])
    return date(start_year, 4, 1), date(start_year + 1, 3, 31)
