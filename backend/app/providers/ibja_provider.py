"""Gold 999 marks for Sovereign Gold Bonds, from IBJA.

RBI redeems SGBs against IBJA's Gold 999 closing price, so that is the mark.
IBJA has no free API. Its home page links a "Daily Opening and Closing Market
Rate" PDF covering about the last 30 days, under a timestamped file name, so
each run fetches exactly one page (to find the link) and one PDF, and nothing
else. IBJA quotes per 10 grams; one SGB unit is one gram, so the per-unit mark
is the rate ÷ 10.

- PM (closing) rate present → `EOD`.
- AM (opening) rate only → `DELAYED`; a later run replaces it with the PM rate.
- Weekends and IBJA holidays ("SUN", "SAT", "Market Holiday") → no row.

Dates older than the PDF covers fall back to `derive_gold_marks`: COMEX gold
(GC=F, USD per troy ounce) × USD→INR ÷ 31.1035. That leaves out Indian import
duty and premium, so it reads several percent low; it is labelled DERIVED.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Sequence
from datetime import UTC, date, datetime, time
from decimal import ROUND_HALF_EVEN, Decimal
from io import BytesIO
from urllib.parse import quote, urljoin
from zoneinfo import ZoneInfo

import httpx

from app.providers.base import DailyBar, History
from app.providers.market_hours import close_instant

GOLD_999 = "GOLD999"
GRAMS_PER_QUOTE = Decimal(10)
GRAMS_PER_TROY_OUNCE = Decimal("31.1035")
LOW_MARK_WARNING = (
    "SGB marks before {first} are DERIVED from GC=F × USDINR ÷ 31.1035 (older than "
    "IBJA's 30-day PDF); they omit Indian import duty and premium and read several percent low"
)

_PDF_LINK = re.compile(r"""href\s*=\s*["']([^"']*30DaysPdf[^"']*\.pdf)["']""", re.IGNORECASE)
_DATE = re.compile(r"^\d{2}-[A-Za-z]{3}-\d{2}$")
_NUMBER = re.compile(r"^\d[\d,]*(\.\d+)?$")
_AM_STRUCK = time(12, 0)


class IbjaProvider:
    name = "IBJA"
    home = "https://ibjarates.com/"

    def __init__(self, client: httpx.AsyncClient) -> None:
        self.client = client

    async def get_history(self, symbols: Sequence[str], start: date, end: date) -> History:
        history = History()
        if GOLD_999 not in symbols:
            return history
        try:
            page = await self.client.get(self.home)
            if page.is_error:
                history.missing[GOLD_999] = f"IBJA home page HTTP {page.status_code}"
                return history
            link = find_pdf_link(page.text, self.home)
            if link is None:
                history.missing[GOLD_999] = "no 30-day rate PDF linked from the IBJA home page"
                return history
            pdf = await self.client.get(link)
        except httpx.HTTPError as exc:
            history.missing[GOLD_999] = f"request failed: {type(exc).__name__}"
            return history
        if pdf.is_error:
            history.missing[GOLD_999] = f"IBJA rate PDF HTTP {pdf.status_code}"
            return history
        try:
            rows = parse_rates_text(extract_pdf_text(pdf.content))
        except Exception as exc:  # a malformed PDF is a miss, not a crash
            history.missing[GOLD_999] = f"unreadable rate PDF: {type(exc).__name__}"
            return history
        if not rows:
            history.missing[GOLD_999] = "rate PDF held no Gold 999 rows"
            return history
        history.covered_from[GOLD_999] = min(day for day, _am, _pm in rows)
        for day, am, pm in rows:
            if start <= day <= end:
                history.add(rate_bar(day, am, pm))
        return history


def find_pdf_link(html: str, base: str) -> str | None:
    match = _PDF_LINK.search(html)
    if match is None:
        return None
    # The file name contains spaces; keep any existing escapes intact.
    return quote(urljoin(base, match.group(1).strip()), safe=":/%?=&")


def extract_pdf_text(content: bytes) -> str:
    from pypdf import PdfReader  # imported lazily: only this job needs it

    reader = PdfReader(BytesIO(content))
    return "\n".join(page.extract_text() or "" for page in reader.pages)


def parse_rates_text(text: str) -> list[tuple[date, Decimal | None, Decimal | None]]:
    """(date, Gold 999 AM per 10 g, Gold 999 PM per 10 g) for each published day.

    Rows are a date followed by the twelve AM/PM columns, Gold 999 first. A
    day with no numeric Gold 999 AM or PM rate (SUN, SAT, Market Holiday) is
    left out; "-" means that half of the day was not published.
    """
    tokens = text.split()
    rows: list[tuple[date, Decimal | None, Decimal | None]] = []
    index = 0
    while index < len(tokens):
        if not _DATE.match(tokens[index]):
            index += 1
            continue
        day = datetime.strptime(tokens[index], "%d-%b-%y").date()
        fields: list[str] = []
        index += 1
        while index < len(tokens) and not _DATE.match(tokens[index]) and len(fields) < 2:
            fields.append(tokens[index])
            index += 1
        am = _rate(fields[0]) if fields else None
        pm = _rate(fields[1]) if len(fields) > 1 else None
        if am is not None or pm is not None:
            rows.append((day, am, pm))
    return rows


def _rate(token: str) -> Decimal | None:
    if not _NUMBER.match(token):
        return None
    value = Decimal(token.replace(",", ""))
    return value if value > 0 else None


def rate_bar(day: date, am: Decimal | None, pm: Decimal | None) -> DailyBar:
    if pm is not None:
        return DailyBar(
            GOLD_999, day, pm / GRAMS_PER_QUOTE, None, "INR", "IBJA", "EOD",
            close_instant("SGB", day),
        )
    assert am is not None
    struck = datetime.combine(day, _AM_STRUCK, tzinfo=ZoneInfo("Asia/Kolkata")).astimezone(UTC)
    return DailyBar(GOLD_999, day, am / GRAMS_PER_QUOTE, None, "INR", "IBJA", "DELAYED", struck)


def derive_gold_marks(
    gold_usd_per_ounce: Sequence[DailyBar],
    usd_inr_on: Callable[[date], Decimal | None],
) -> list[DailyBar]:
    """INR per gram from COMEX gold: GC=F × USD→INR ÷ 31.1035, labelled DERIVED.

    Dated by the GC=F bar's own (New York) trade date; a date with no USD→INR
    rate on or before it produces no mark rather than a guess.
    """
    marks: list[DailyBar] = []
    for bar in gold_usd_per_ounce:
        rate = usd_inr_on(bar.trade_date)
        if rate is None:
            continue
        per_gram = (bar.close * rate / GRAMS_PER_TROY_OUNCE).quantize(
            Decimal("0.000001"), rounding=ROUND_HALF_EVEN
        )
        marks.append(
            DailyBar(
                GOLD_999, bar.trade_date, per_gram, None, "INR", "DERIVED", "DERIVED",
                bar.closed_at,
            )
        )
    return marks
