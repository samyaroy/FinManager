from datetime import date
from decimal import Decimal

from app.services.schedules import add_months, payment_dates, per_payment


def test_month_end_schedule_stays_on_valid_dates() -> None:
    assert add_months(date(2024, 1, 31), 1) == date(2024, 2, 29)
    assert payment_dates(date(2024, 1, 31), date(2024, 4, 30), "MONTHLY", date(2024, 12, 31)) == [
        date(2024, 1, 31),
        date(2024, 2, 29),
        date(2024, 3, 29),
        date(2024, 4, 29),
    ]


def test_quarterly_payment_is_exact_decimal() -> None:
    assert per_payment(Decimal("300000"), Decimal("8.75"), "QUARTERLY") == Decimal("6562.500000")
