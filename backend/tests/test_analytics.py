from datetime import date
from decimal import Decimal

from app.services.analytics import maximum_drawdown, time_weighted_return, xirr


def test_xirr_known_annual_series() -> None:
    result = xirr([(date(2020, 1, 1), Decimal("-1000")), (date(2021, 1, 1), Decimal("1100"))])
    assert result is not None
    assert result.quantize(Decimal("0.0001")) == Decimal("0.0997")


def test_xirr_without_sign_change_is_none() -> None:
    assert xirr([(date(2020, 1, 1), Decimal("10")), (date(2021, 1, 1), Decimal("20"))]) is None


def test_other_analytics() -> None:
    assert time_weighted_return([Decimal("0.1"), Decimal("-0.1")]) == Decimal("-0.01")
    assert maximum_drawdown([Decimal(100), Decimal(120), Decimal(90), Decimal(110)]) == Decimal(
        "-0.25"
    )
