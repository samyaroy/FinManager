from __future__ import annotations

from datetime import date
from decimal import Decimal
from typing import Sequence

import numpy as np
from scipy.optimize import brentq

Cashflow = tuple[date, Decimal]


def xirr(cashflows: Sequence[Cashflow]) -> Decimal | None:
    if (
        len(cashflows) < 2
        or not any(v < 0 for _, v in cashflows)
        or not any(v > 0 for _, v in cashflows)
    ):
        return None
    origin = min(day for day, _ in cashflows)

    def npv(rate: float) -> float:
        # Conversion is isolated at scipy's numerical boundary; application
        # money remains Decimal before and after the root search.
        rate_value = np.longdouble(str(rate))
        total = np.longdouble(0)
        for day, value in cashflows:
            amount = np.longdouble(format(value, "f"))
            years = np.longdouble((day - origin).days) / np.longdouble(365)
            total += amount / ((np.longdouble(1) + rate_value) ** years)
        return total

    try:
        return Decimal(str(brentq(npv, -0.999999, 1000.0)))
    except ValueError:
        return None


def time_weighted_return(period_returns: Sequence[Decimal]) -> Decimal:
    growth = Decimal(1)
    for value in period_returns:
        growth *= Decimal(1) + value
    return growth - Decimal(1)


def maximum_drawdown(values: Sequence[Decimal]) -> Decimal:
    if not values:
        return Decimal(0)
    peak = values[0]
    worst = Decimal(0)
    for value in values:
        peak = max(peak, value)
        if peak:
            worst = min(worst, value / peak - Decimal(1))
    return worst
