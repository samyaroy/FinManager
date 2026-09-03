from datetime import date, timedelta
from decimal import Decimal

from hypothesis import given
from hypothesis import strategies as st

from app.services.ledger import FifoLot, consume_fifo


@given(
    quantities=st.lists(st.integers(min_value=1, max_value=1000), min_size=1, max_size=20),
    fraction=st.integers(min_value=1, max_value=100),
)
def test_fifo_preserves_quantity_and_order(quantities: list[int], fraction: int) -> None:
    opened = [Decimal(value) for value in quantities]
    total = sum(opened, Decimal(0))
    sell = max(Decimal(1), (total * Decimal(fraction) / Decimal(100)).quantize(Decimal(1)))
    sell = min(sell, total)
    lots = [
        FifoLot(date(2020, 1, 1) + timedelta(days=i), quantity, Decimal(i + 1))
        for i, quantity in enumerate(opened)
    ]
    disposals = consume_fifo(lots, sell, Decimal("10"))
    assert sum((item.quantity for item in disposals), Decimal(0)) == sell
    assert sum((lot.quantity for lot in lots), Decimal(0)) == total - sell
    assert [item.lot_index for item in disposals] == sorted(item.lot_index for item in disposals)


def test_fifo_reference_blended_cost() -> None:
    lots = [
        FifoLot(date(2024, 1, 1), Decimal(3), Decimal("3640.63")),
        FifoLot(date(2024, 2, 1), Decimal(10), Decimal("3395.53")),
    ]
    total_cost = sum((lot.quantity * lot.cost_per_unit for lot in lots), Decimal(0))
    assert (total_cost / Decimal(13)).quantize(Decimal("0.0001")) == Decimal("3452.0915")
