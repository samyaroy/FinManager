"""History providers and calendars, against synthetic recorded payloads.

No network: every response comes from an httpx.MockTransport, and every
symbol, price and file name is invented.
"""

from __future__ import annotations

from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

import httpx
import pytest

from app.providers.amfi_provider import MfApiHistoryProvider, navs_as_bars, parse_mfapi
from app.providers.base import DailyBar, History, ProviderError, Quote
from app.providers.coingecko_provider import CoinGeckoHistoryProvider, parse_market_chart
from app.providers.fx_provider import FxHistoryProvider, parse_timeseries
from app.providers.ibja_provider import (
    GOLD_999,
    IbjaProvider,
    derive_gold_marks,
    extract_pdf_text,
    find_pdf_link,
    parse_rates_text,
    rate_bar,
)
from app.providers.market_hours import (
    close_instant,
    has_trading_day,
    latest_final_date,
    market_for,
)
from app.providers.yfinance_provider import YahooHistoryProvider, parse_chart
from app.services.price_history import Coverage, windows_needed
from tests.history_support import at_ist

NY = ZoneInfo("America/New_York")


def opens(day: date, zone: ZoneInfo, at: time) -> int:
    """Yahoo stamps a daily bar with the session's opening instant."""
    return int(datetime.combine(day, at, tzinfo=zone).timestamp())


def chart(
    rows: list[tuple[date, float | None, float | None]],
    *,
    zone: str = "Asia/Kolkata",
    currency: str = "INR",
    price_hint: int = 2,
    events: dict | None = None,
) -> dict:
    tz = ZoneInfo(zone)
    at = time(9, 30) if zone == "America/New_York" else time(9, 15)
    result = {
        "meta": {"currency": currency, "exchangeTimezoneName": zone, "priceHint": price_hint},
        "timestamp": [opens(day, tz, at) for day, _c, _a in rows],
        "indicators": {
            "quote": [{"close": [close for _d, close, _a in rows]}],
            "adjclose": [{"adjclose": [adj for _d, _c, adj in rows]}],
        },
    }
    if events:
        result["events"] = events
    return result


async def no_sleep(_seconds: float) -> None:
    return None


class Recorder:
    """A MockTransport handler that serves canned responses by URL path."""

    def __init__(self, routes: dict[str, tuple[int, object]]) -> None:
        self.routes = routes
        self.requests: list[httpx.Request] = []

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        for fragment, (status, body) in self.routes.items():
            if fragment in request.url.path:
                if isinstance(body, bytes):
                    return httpx.Response(status, content=body)
                if isinstance(body, str):
                    return httpx.Response(status, text=body)
                return httpx.Response(status, json=body)
        return httpx.Response(404, json={"chart": {"result": None}})

    def client(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(transport=httpx.MockTransport(self))


# --- Yahoo -------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("monday", "close_utc_hour"),
    [
        (date(2026, 3, 2), 21),   # EST: 16:00 New York = 21:00 UTC
        (date(2026, 3, 9), 20),   # EDT, the day after the spring switch
        (date(2026, 10, 26), 20),  # EDT
        (date(2026, 11, 2), 21),  # EST, the day after the autumn switch
    ],
)
def test_a_us_close_fetched_tuesday_morning_in_india_is_dated_monday(monday, close_utc_hour):
    tuesday_run = at_ist(monday + timedelta(days=1), 7, 30)
    history = History()

    parse_chart(
        "SYNUS", chart([(monday, 101.25, 100.9)], zone="America/New_York", currency="USD"),
        monday - timedelta(days=7), monday + timedelta(days=1), tuesday_run, history,
    )

    (bar,) = history.bars["SYNUS"]
    assert bar.trade_date == monday
    assert bar.close == Decimal("101.25") and bar.currency == "USD"
    assert bar.closed_at == datetime.combine(monday, time(close_utc_hour), tzinfo=UTC)
    assert latest_final_date("US", tuesday_run) == monday


def test_a_us_session_still_trading_is_not_stored():
    monday = date(2026, 11, 2)
    mid_session = datetime.combine(monday, time(13), tzinfo=NY)
    history = History()
    parse_chart(
        "SYNUS", chart([(monday, 99.0, None)], zone="America/New_York", currency="USD"),
        monday - timedelta(days=3), monday, mid_session, history,
    )
    assert "SYNUS" not in history.bars


def test_nse_closes_quantize_to_the_price_hint_and_skip_nulls():
    days = [date(2026, 11, 10), date(2026, 11, 11), date(2026, 11, 12)]
    payload = chart(
        [(days[0], 1234.5499999999, 1220.123456789), (days[1], None, None), (days[2], 1240.1, None)]
    )
    history = History()
    parse_chart("SYNIN.NS", payload, days[0], days[-1], at_ist(days[-1], 18), history)
    bars = history.bars["SYNIN.NS"]
    assert [b.trade_date for b in bars] == [days[0], days[2]]
    assert bars[0].close == Decimal("1234.55")
    assert bars[0].adj_close == Decimal("1220.123457")
    assert bars[1].close == Decimal("1240.10") and bars[1].adj_close is None
    assert all(b.staleness == "EOD" and b.source == "YFINANCE" for b in bars)


def test_split_and_dividend_events_become_corporate_actions():
    day = date(2026, 11, 10)
    stamp = opens(day, ZoneInfo("Asia/Kolkata"), time(9, 15))
    payload = chart(
        [(day, 500.0, 500.0)],
        events={
            "splits": {str(stamp): {"date": stamp, "numerator": 2, "denominator": 1,
                                    "splitRatio": "2:1"}},
            "dividends": {str(stamp): {"date": stamp, "amount": 12.5}},
        },
    )
    history = History()
    parse_chart("SYNIN.NS", payload, day, day, at_ist(day, 18), history)
    actions = {(a.kind, a.on, a.detail) for a in history.actions["SYNIN.NS"]}
    assert actions == {("SPLIT", day, "2:1"), ("DIVIDEND", day, "12.5")}


async def test_an_nse_symbol_falls_back_to_its_bse_listing():
    day = date(2026, 11, 12)
    recorder = Recorder({
        "/SYNIN.NS": (404, {"chart": {"result": None, "error": {"description": "Not Found"}}}),
        "/SYNIN.BO": (200, {"chart": {"result": [chart([(day, 77.7, None)])], "error": None}}),
    })
    async with recorder.client() as client:
        provider = YahooHistoryProvider(client, sleep=no_sleep, now=lambda: at_ist(day, 18))
        history = await provider.get_history(["SYNIN.NS"], day, day)
    assert [b.close for b in history.bars["SYNIN.NS"]] == [Decimal("77.70")]
    assert "SYNIN.NS" not in history.missing
    assert any("used BSE SYNIN.BO" in w for w in history.warnings)


async def test_a_symbol_missing_on_both_exchanges_is_reported():
    recorder = Recorder({})
    async with recorder.client() as client:
        provider = YahooHistoryProvider(client, sleep=no_sleep)
        history = await provider.get_history(["GONE.NS"], date(2026, 11, 2), date(2026, 11, 6))
    assert history.missing == {"GONE.NS": "symbol not found"}
    assert [r.url.path.rsplit("/", 1)[-1] for r in recorder.requests] == ["GONE.NS", "GONE.BO"]


async def test_yahoo_requests_go_in_groups_with_a_pause_between():
    day = date(2026, 11, 12)
    body = {"chart": {"result": [chart([(day, 10.0, None)])], "error": None}}
    recorder = Recorder({"/S": (200, body)})
    pauses: list[float] = []

    async def sleep(seconds: float) -> None:
        pauses.append(seconds)

    async with recorder.client() as client:
        provider = YahooHistoryProvider(
            client, group_size=2, pause_seconds=1.5, sleep=sleep, now=lambda: at_ist(day, 18)
        )
        history = await provider.get_history(["S1.NS", "S2.NS", "S3.NS", "S1.NS"], day, day)
    assert sorted(history.bars) == ["S1.NS", "S2.NS", "S3.NS"]  # duplicates asked once
    assert len(recorder.requests) == 3 and pauses == [1.5]


# --- mfapi / AMFI --------------------------------------------------------------------


def test_mfapi_navs_are_dated_by_the_nav_date_not_the_fetch_date():
    body = {
        "meta": {"scheme_code": 900001},
        "data": [
            {"date": "13-11-2026", "nav": "45.67890"},
            {"date": "12-11-2026", "nav": "45.12340"},
            {"date": "11-11-2026", "nav": "0.00000"},   # nonsense: dropped
            {"date": "2026-11-10", "nav": "44.00000"},  # wrong format: dropped
            {"date": "01-10-2026", "nav": "40.00000"},  # outside the window
        ],
    }
    history = History()
    parse_mfapi("900001", body, date(2026, 11, 1), date(2026, 11, 30), history)
    bars = sorted(history.bars["900001"], key=lambda b: b.trade_date)
    assert [(b.trade_date, b.close) for b in bars] == [
        (date(2026, 11, 12), Decimal("45.12340")),
        (date(2026, 11, 13), Decimal("45.67890")),
    ]
    assert bars[0].closed_at == close_instant("MF", date(2026, 11, 12))


async def test_mfapi_reports_empty_and_failed_schemes():
    recorder = Recorder({"/mf/900002": (200, {"data": []}), "/mf/900003": (500, "boom")})
    pauses: list[float] = []

    async def sleep(seconds: float) -> None:
        pauses.append(seconds)

    async with recorder.client() as client:
        history = await MfApiHistoryProvider(client, sleep=sleep).get_history(
            ["900002", "900003"], date(2026, 11, 1), date(2026, 11, 13)
        )
    assert history.missing == {"900002": "no NAVs in range", "900003": "HTTP 500"}
    assert pauses == [1.0]


def test_navall_quotes_become_bars_on_their_own_date():
    nav_day = date(2026, 11, 12)
    quotes = {
        "900004": Quote("900004", Decimal("12.3456"), "INR",
                        datetime.combine(nav_day, time(0), tzinfo=UTC), "AMFI", "EOD"),
    }
    history = navs_as_bars(quotes, date(2026, 11, 1), date(2026, 11, 13))
    (bar,) = history.bars["900004"]
    assert (bar.trade_date, bar.close, bar.source) == (nav_day, Decimal("12.3456"), "AMFI")


# --- CoinGecko ---------------------------------------------------------------------


def ms(day: date, hour: int = 0, minute: int = 0) -> int:
    return int(datetime.combine(day, time(hour, minute), tzinfo=UTC).timestamp() * 1000)


def test_a_crypto_close_is_the_point_nearest_the_next_utc_midnight():
    body = {
        "prices": [
            [ms(date(2026, 11, 13), 12), 5_000_000.0],        # midday: not a close
            [ms(date(2026, 11, 13), 23, 50), 5_100_000.0],    # 10 min before midnight
            [ms(date(2026, 11, 14), 0, 5), 5_123_456.789],    # 5 min after: nearer, wins
            [ms(date(2026, 11, 15), 0, 40), 5_200_000.0],     # 40 min off: ignored
        ]
    }
    history = History()
    parse_market_chart("syn-coin", body, date(2026, 11, 1), date(2026, 11, 30), history)
    (bar,) = history.bars["syn-coin"]
    assert bar.trade_date == date(2026, 11, 13)  # the UTC date that midnight ends
    assert bar.close == Decimal("5123456.789000")
    assert bar.closed_at == datetime(2026, 11, 14, tzinfo=UTC)


async def test_coingecko_history_is_clamped_to_its_free_window():
    now = datetime(2026, 12, 3, 12, tzinfo=UTC)
    recorder = Recorder({"/coins/syn-coin/": (200, {"prices": []})})
    async with recorder.client() as client:
        provider = CoinGeckoHistoryProvider(client, "demo-key", sleep=no_sleep, now=lambda: now)
        history = await provider.get_history(["syn-coin"], date(2025, 1, 1), date(2026, 12, 2))
    earliest = date(2025, 12, 4)  # 365 days ending today
    assert any(earliest.isoformat() in w and "365" in w for w in history.warnings)
    (request,) = recorder.requests
    first_close = datetime.combine(earliest + timedelta(days=1), time(0), tzinfo=UTC)
    assert int(request.url.params["from"]) == int((first_close - timedelta(hours=1)).timestamp())
    assert request.headers["x-cg-demo-api-key"] == "demo-key"
    assert provider.pause_seconds == 2.5
    assert CoinGeckoHistoryProvider(client).pause_seconds == 13.0


# --- Frankfurter / ECB -------------------------------------------------------------


def test_frankfurter_timeseries_parses_to_exact_decimals():
    body = {
        "amount": 1.0, "base": "USD", "start_date": "2026-11-02", "end_date": "2026-11-06",
        "rates": {
            "2026-11-02": {"INR": 88.123},
            "2026-11-03": {"INR": 88.2},
            "2026-11-04": {},
            "2026-10-30": {"INR": 87.9},  # outside the requested window
        },
    }
    assert parse_timeseries(body, date(2026, 11, 2), date(2026, 11, 6)) == {
        date(2026, 11, 2): Decimal("88.123"),
        date(2026, 11, 3): Decimal("88.2"),
    }


async def test_fx_history_is_requested_a_year_at_a_time():
    recorder = Recorder({"..": (200, {"rates": {"2024-06-03": {"INR": 83.5}}})})
    async with recorder.client() as client:
        rates = await FxHistoryProvider(client, sleep=no_sleep).get_rates(
            ["USD", "INR"], date(2024, 1, 1), date(2025, 6, 30)
        )
    assert [r.url.path for r in recorder.requests] == [
        "/2024-01-01..2024-12-31",
        "/2025-01-01..2025-06-30",
    ]
    assert all(r.url.params["from"] == "USD" for r in recorder.requests)
    assert rates == {"USD": {date(2024, 6, 3): Decimal("83.5")}}


async def test_fx_history_raises_on_a_server_error():
    recorder = Recorder({"..": (503, "down")})
    async with recorder.client() as client:
        with pytest.raises(ProviderError):
            await FxHistoryProvider(client, sleep=no_sleep).get_rates(
                ["USD"], date(2026, 11, 1), date(2026, 11, 13)
            )


# --- IBJA ----------------------------------------------------------------------------


def minimal_pdf(lines: list[str]) -> bytes:
    """A one-page PDF whose text is `lines`, written by hand (no PDF library needed)."""
    content = "BT /F1 9 Tf 40 800 Td 12 TL " + " ".join(f"({line}) '" for line in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
        "/Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>",
        f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for number, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{number} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += b"".join(f"{offset:010d} 00000 n \n".encode() for offset in offsets)
    out += (
        f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n"
    ).encode()
    return out


# Synthetic rates in IBJA's layout: date, Gold 999 AM, Gold 999 PM, other columns.
RATE_LINES = [
    "Daily Opening and Closing Market Rate",
    "Date Gold 999 AM PM Gold 995 AM PM Silver 999 AM PM",
    "13-Nov-26 125,430 - 124,928 - 151,000 -",
    "12-Nov-26 125,010 125,610 124,510 125,107 150,200 150,900",
    "11-Nov-26 Market Holiday",
    "09-Nov-26 - 124,700 - 124,200 - 149,800",
    "08-Nov-26 SUN SUN SUN SUN SUN SUN",
    "07-Nov-26 SAT SAT SAT SAT SAT SAT",
    "06-Nov-26 124,100 124,350 123,600 123,850 148,000 148,400",
]


def test_rate_rows_keep_gold_999_and_skip_holidays_and_weekends():
    rows = parse_rates_text("\n".join(RATE_LINES))
    assert rows == [
        (date(2026, 11, 13), Decimal("125430"), None),
        (date(2026, 11, 12), Decimal("125010"), Decimal("125610")),
        (date(2026, 11, 9), None, Decimal("124700")),
        (date(2026, 11, 6), Decimal("124100"), Decimal("124350")),
    ]


def test_pm_rate_is_eod_and_am_only_is_delayed_per_gram():
    pm = rate_bar(date(2026, 11, 12), Decimal("125010"), Decimal("125610"))
    am = rate_bar(date(2026, 11, 13), Decimal("125430"), None)
    assert (pm.close, pm.staleness, pm.source) == (Decimal("12561"), "EOD", "IBJA")
    assert pm.closed_at == close_instant("SGB", date(2026, 11, 12))
    assert (am.close, am.staleness) == (Decimal("12543"), "DELAYED")
    assert am.closed_at == datetime(2026, 11, 13, 6, 30, tzinfo=UTC)  # 12:00 IST


def test_the_pdf_link_is_found_and_escaped():
    html = (
        '<a href="/about">About</a>'
        '<a class="x" href="/Upload/30DaysPdf/Synthetic Rates 13-11-2026.pdf">30 days</a>'
    )
    assert find_pdf_link(html, "https://ibja.example/") == (
        "https://ibja.example/Upload/30DaysPdf/Synthetic%20Rates%2013-11-2026.pdf"
    )
    assert find_pdf_link('<a href="/Upload/30DaysPdf/a%20b.pdf">', "https://ibja.example/") == (
        "https://ibja.example/Upload/30DaysPdf/a%20b.pdf"
    )
    assert find_pdf_link("<p>no link</p>", "https://ibja.example/") is None


def test_text_survives_a_round_trip_through_a_pdf():
    assert parse_rates_text(extract_pdf_text(minimal_pdf(RATE_LINES))) == parse_rates_text(
        "\n".join(RATE_LINES)
    )


async def test_ibja_reads_one_page_and_one_pdf():
    home = '<a href="/Upload/30DaysPdf/Synthetic Rates.pdf">rates</a>'
    recorder = Recorder({
        "/Upload/30DaysPdf/": (200, minimal_pdf(RATE_LINES)),
        "/": (200, home),
    })
    async with recorder.client() as client:
        provider = IbjaProvider(client)
        provider.home = "https://ibja.example/"
        history = await provider.get_history([GOLD_999], date(2026, 11, 9), date(2026, 11, 30))
    assert len(recorder.requests) == 2
    bars = sorted(history.bars[GOLD_999], key=lambda b: b.trade_date)
    assert [(b.trade_date, b.close, b.staleness) for b in bars] == [
        (date(2026, 11, 9), Decimal("12470"), "EOD"),
        (date(2026, 11, 12), Decimal("12561"), "EOD"),
        (date(2026, 11, 13), Decimal("12543"), "DELAYED"),
    ]
    assert history.covered_from[GOLD_999] == date(2026, 11, 6)


async def test_an_unreadable_pdf_is_a_miss_not_a_crash():
    recorder = Recorder({
        "/Upload/30DaysPdf/": (200, b"not a pdf"),
        "/": (200, '<a href="/Upload/30DaysPdf/r.pdf">'),
    })
    async with recorder.client() as client:
        provider = IbjaProvider(client)
        provider.home = "https://ibja.example/"
        history = await provider.get_history([GOLD_999], date(2026, 11, 1), date(2026, 11, 30))
    assert history.missing[GOLD_999].startswith("unreadable rate PDF")


def test_derived_gold_marks_use_comex_and_the_stored_rate():
    gc = [
        gc_bar(date(2026, 10, 1), "2650.40"),
        gc_bar(date(2026, 10, 2), "2660.00"),  # no USD→INR rate: no mark
    ]
    rates = {date(2026, 10, 1): Decimal("88.00")}
    marks = derive_gold_marks(gc, rates.get)
    (mark,) = marks
    # 2650.40 × 88.00 ÷ 31.1035, to six places
    assert (mark.trade_date, mark.close) == (date(2026, 10, 1), Decimal("7498.680213"))
    assert (mark.source, mark.staleness) == ("DERIVED", "DERIVED")


def gc_bar(day: date, close: str) -> DailyBar:
    return DailyBar("GC=F", day, Decimal(close), None, "USD", "YFINANCE", "EOD",
                    close_instant("US", day))


# --- calendars and windows --------------------------------------------------------


@pytest.mark.parametrize(
    ("market", "before", "after"),
    [
        ("IN", at_ist(date(2026, 11, 12), 15, 59), at_ist(date(2026, 11, 12), 16)),
        ("MF", at_ist(date(2026, 11, 12), 22, 59), at_ist(date(2026, 11, 12), 23)),
        ("SGB", at_ist(date(2026, 11, 12), 17, 29), at_ist(date(2026, 11, 12), 17, 30)),
    ],
)
def test_a_close_is_final_only_after_its_market_publishes_it(market, before, after):
    assert latest_final_date(market, before) == date(2026, 11, 11)
    assert latest_final_date(market, after) == date(2026, 11, 12)


def test_the_crypto_close_of_a_date_is_final_at_the_next_utc_midnight():
    assert latest_final_date("CRYPTO", datetime(2026, 11, 13, 0, 1, tzinfo=UTC)) == date(
        2026, 11, 12
    )
    assert close_instant("CRYPTO", date(2026, 11, 12)) == datetime(2026, 11, 13, tzinfo=UTC)


def test_markets_are_chosen_by_kind_then_exchange():
    assert market_for("SGB", None, "IN") == "SGB"
    assert market_for("MUTUAL_FUND", None, "IN") == "MF"
    assert market_for("CRYPTO", None, None) == "CRYPTO"
    assert market_for("EQUITY", "BSE", "IN") == "IN"
    assert market_for("EQUITY", None, "US") == "US"
    assert market_for("EQUITY", "DFM", "AE") is None  # Dubai stays manual


def test_weekends_hold_no_trading_day_except_for_crypto():
    saturday, sunday = date(2026, 11, 7), date(2026, 11, 8)
    assert not has_trading_day("IN", saturday, sunday)
    assert has_trading_day("CRYPTO", saturday, sunday)
    assert has_trading_day("US", saturday, sunday + timedelta(days=1))
    assert not has_trading_day("IN", sunday, saturday)


@pytest.mark.parametrize(
    ("need_from", "end", "held", "expected"),
    [
        # Nothing stored: the whole window.
        ((10, 1), (11, 13), None, [((10, 1), (11, 13))]),
        # A backdated first trade: the missing prefix, and nothing after the last close.
        ((9, 20), (11, 13), ((10, 1), (11, 13), None), [((9, 20), (9, 30))]),
        # An outage: from the day after the last close.
        ((10, 1), (11, 13), ((10, 1), (11, 6), None), [((11, 7), (11, 13))]),
        # A hole a peer traded through: from the hole.
        ((10, 1), (11, 13), ((10, 1), (11, 13), (10, 28)), [((10, 28), (11, 13))]),
        # A refetch from a later date never reaches back before it.
        ((11, 10), (11, 13), ((10, 1), (11, 6), None), [((11, 10), (11, 13))]),
        # Up to date.
        ((10, 1), (11, 13), ((10, 1), (11, 13), None), []),
        # The first trade is after the last final session.
        ((11, 14), (11, 13), None, []),
    ],
)
def test_windows_needed(need_from, end, held, expected):
    def d(month_day):
        return date(2026, *month_day)

    coverage = None if held is None else Coverage(
        d(held[0]), d(held[1]), d(held[2]) if held[2] else None
    )
    assert windows_needed(d(need_from), d(end), coverage) == [
        (d(lo), d(hi)) for lo, hi in expected
    ]
