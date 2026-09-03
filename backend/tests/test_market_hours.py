from datetime import UTC, date, datetime

from app.providers.market_hours import should_fetch


def test_crypto_is_always_fetchable() -> None:
    assert should_fetch("COINGECKO", None, datetime(2026, 9, 6, 2, tzinfo=UTC))


def test_nse_only_fetches_during_local_market_hours() -> None:
    assert should_fetch("YFINANCE", "NSE", datetime(2026, 9, 3, 5, tzinfo=UTC))
    assert not should_fetch("YFINANCE", "NSE", datetime(2026, 9, 3, 12, tzinfo=UTC))


def test_market_holiday_closes_exchange() -> None:
    now = datetime(2026, 9, 3, 5, tzinfo=UTC)
    assert not should_fetch("YFINANCE", "NSE", now, {date(2026, 9, 3)})


def test_amfi_has_one_daily_window() -> None:
    assert should_fetch("AMFI", None, datetime(2026, 9, 3, 15, 35, tzinfo=UTC))
    assert not should_fetch("AMFI", None, datetime(2026, 9, 3, 16, tzinfo=UTC))
