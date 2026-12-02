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


# --- Daily series with flows: a six-day series checked by hand --------------------
#
#  day  value   flow                     return, by hand
#  1    1010    buy 1000 (in)            1010 / (0 + 1000) − 1           =  0.0100
#  2    1030.2  —                        1030.2 / 1010 − 1               =  0.0200
#  3    1520    buy 500 (in)             1520 / (1030.2 + 500) − 1       = −0.0067
#  4    —       (no price)               none
#  5    950     sell for 600 (out)       (950 + 600) / 1520 − 1          =  0.0197
#  6    940     dividend 20 paid (out)   (940 + 20) / 950 − 1            =  0.0105
#
#  TWRR = 1.01 × 1.02 × (1520 / 1530.2) × (1550 / 1520) × (960 / 950) − 1
#       = 1.0302 × 1550 / 1530.2 × 960 / 950 − 1 = 0.0545 (4 dp)
#  Max drawdown: the index peaks at 1.0302 on day 2 and falls by 1520 / 1530.2 − 1
#       = −0.0067 on day 3; it never falls further below a peak.

from app.services.analytics import (  # noqa: E402
    DayFlows,
    daily_returns,
    drawdowns,
    growth_index,
    rolling_volatility,
)

D = [date(2026, 11, n) for n in range(1, 7)]
VALUES = [
    (D[0], Decimal("1010")),
    (D[1], Decimal("1030.2")),
    (D[2], Decimal("1520")),
    (D[3], None),
    (D[4], Decimal("950")),
    (D[5], Decimal("940")),
]
FLOWS = {
    D[0]: DayFlows(inflow=Decimal("1000")),
    D[2]: DayFlows(inflow=Decimal("500")),
    D[4]: DayFlows(outflow=Decimal("-600")),
    D[5]: DayFlows(outflow=Decimal("-20")),
}
FOUR = Decimal("0.0001")


def test_daily_returns_take_flows_out():
    returns = [r for _d, r in daily_returns(VALUES, FLOWS)]
    assert [r.quantize(FOUR) if r is not None else None for r in returns] == [
        Decimal("0.0100"), Decimal("0.0200"), Decimal("-0.0067"), None,
        Decimal("0.0197"), Decimal("0.0105"),
    ]


def test_twrr_and_drawdown_match_the_hand_series():
    returns = [r for _d, r in daily_returns(VALUES, FLOWS)]
    twrr = time_weighted_return([r for r in returns if r is not None])
    assert twrr.quantize(FOUR) == Decimal("0.0545")
    index = growth_index(returns)
    assert maximum_drawdown([Decimal(1)] + [g for g in index if g is not None]).quantize(
        FOUR
    ) == Decimal("-0.0067")
    falls = drawdowns(index)
    assert falls[3] is None and falls[2].quantize(FOUR) == Decimal("-0.0067")
    assert index[-1] - 1 == twrr  # the growth index ends at the TWRR


def test_a_gap_carries_its_flows_to_the_next_valued_day():
    values = [(D[0], Decimal("100")), (D[1], None), (D[2], Decimal("160"))]
    flows = {D[1]: DayFlows(inflow=Decimal("50"))}  # bought on the unpriced day
    # (160) / (100 + 50) − 1, not 160 / 100 − 1 = +60 %.
    assert daily_returns(values, flows)[2][1].quantize(FOUR) == Decimal("0.0667")


def test_nothing_held_has_no_return():
    values = [(D[0], Decimal(0)), (D[1], Decimal(0))]
    assert [r for _d, r in daily_returns(values, {})] == [None, None]


def test_selling_everything_is_a_return_not_a_total_loss():
    values = [(D[0], Decimal("100")), (D[1], Decimal(0))]
    flows = {D[1]: DayFlows(outflow=Decimal("-105"))}
    assert daily_returns(values, flows)[1][1] == Decimal("0.05")


def test_rolling_volatility_needs_a_full_window_and_annualises_with_root_365():
    returns = [
        (date(2026, 11, n), Decimal(r))
        for n, r in zip(range(1, 6), ["0.01", "-0.01", "0.01", "-0.01", "0.01"], strict=True)
    ]
    vol = rolling_volatility(returns, 4)
    assert vol[:3] == [None, None, None]
    # Sample stdev of ±0.01 over four days = √(4 × 0.0001 / 3); × √365 = 0.2206
    assert vol[3].quantize(FOUR) == Decimal("0.2206")
    assert vol[4].quantize(FOUR) == Decimal("0.2206")
