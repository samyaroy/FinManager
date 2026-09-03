from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.schemas.api import MoneyDTO, NetWorthDTO, NewSavingsAccountInput, money


def test_money_serializes_as_plain_decimal_string() -> None:
    value = MoneyDTO(amount=Decimal("0.0000938"), currency="INR")
    assert value.model_dump(mode="json") == {"amount": "0.0000938", "currency": "INR"}


def test_response_models_use_camel_case_once() -> None:
    dto = NetWorthDTO(
        investable=money("1"),
        total_including_assets=money("2"),
        have=money("2"),
        owe=money("0"),
        invested=money("1"),
        day_change=money("0"),
        day_change_pct=0,
        all_time_change=money("1"),
        all_time_change_pct=100,
        xirr_pct=None,
        target=money("10"),
        projected_target_date=None,
        as_of="2026-09-03T00:00:00Z",
    )
    body = dto.model_dump(mode="json", by_alias=True)
    assert body["totalIncludingAssets"]["amount"] == "2"
    assert "total_including_assets" not in body


def test_savings_account_threshold_matches_mode() -> None:
    account = NewSavingsAccountInput(
        institution="HDFC Bank",
        nickname="Emergency fund",
        thresholdMode="target",
        threshold="500000",
    )
    assert account.threshold == Decimal("500000")

    with pytest.raises(ValidationError):
        NewSavingsAccountInput(institution="HDFC Bank", nickname="Bills", thresholdMode="floor")
