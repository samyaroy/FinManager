from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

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


# ---------------------------------------------------------------------------
# Daily series: returns net of flows, growth, drawdown and volatility.
# Everything stays Decimal; ratios are fractions (0.0123 = 1.23 %).
# ---------------------------------------------------------------------------

# The value series has a point on every calendar date, weekends included,
# so volatility is annualised with √365 rather than √252.
DAYS_PER_YEAR = 365


@dataclass(frozen=True)
class DayFlows:
    """Money that moved into (inflow ≥ 0) or out of (outflow ≤ 0) the scope on a date."""

    inflow: Decimal = Decimal(0)
    outflow: Decimal = Decimal(0)


def daily_returns(
    values: Sequence[tuple[date, Decimal | None]],
    flows: Mapping[date, DayFlows],
) -> list[tuple[date, Decimal | None]]:
    """The return of each date, with money moved in or out taken out of it.

        r_t = (V_t − F_out) / (V_{t−1} + F_in) − 1

    Inflows count from the start of the day, so a new position's first day
    earns close ÷ cost − 1. Outflows (sales, dividends paid out) count at its
    end, so selling everything is a return, not −100 %. A date whose value is
    unknown (`None`) has no return; the next known date spans the gap, with
    every flow in between. Before anything is held there is no return.
    """
    out: list[tuple[date, Decimal | None]] = []
    previous: Decimal | None = None
    pending_in = pending_out = Decimal(0)
    for day, value in values:
        flow = flows.get(day)
        if flow is not None:
            pending_in += flow.inflow
            pending_out += flow.outflow
        if value is None:
            out.append((day, None))
            continue
        base = (previous or Decimal(0)) + pending_in
        out.append((day, (value - pending_out) / base - 1 if base > 0 else None))
        previous = value
        pending_in = pending_out = Decimal(0)
    return out


def growth_index(returns: Sequence[Decimal | None]) -> list[Decimal | None]:
    """Growth of 1 through each date.

    `None` on a date with no return (before the first, or a date with no
    price): the level is not carried across a gap, so a chart breaks there
    rather than drawing a flat line through days nobody priced. The next
    return spans the gap, so the growth after it is unaffected.
    """
    growth = Decimal(1)
    out: list[Decimal | None] = []
    for value in returns:
        if value is None:
            out.append(None)
            continue
        growth *= 1 + value
        out.append(growth)
    return out


def drawdowns(index: Sequence[Decimal | None]) -> list[Decimal | None]:
    """Each date's fall from the highest growth so far, the start (1) included.

    Taken on the growth index rather than the value, so a sale does not
    look like a crash and a purchase does not look like a rally.
    """
    peak = Decimal(1)
    out: list[Decimal | None] = []
    for value in index:
        if value is None:
            out.append(None)
            continue
        peak = max(peak, value)
        out.append(value / peak - 1)
    return out


def sample_stdev(values: Sequence[Decimal]) -> Decimal | None:
    if len(values) < 2:
        return None
    mean = sum(values, Decimal(0)) / len(values)
    variance = sum(((v - mean) ** 2 for v in values), Decimal(0)) / (len(values) - 1)
    return variance.sqrt()


def rolling_volatility(
    returns: Sequence[tuple[date, Decimal | None]],
    window_days: int,
    days_per_year: int = DAYS_PER_YEAR,
) -> list[Decimal | None]:
    """Annualised volatility of the returns in the trailing `window_days`.

    `None` until the series has a full window of history behind it, so the
    first few weeks never show a confident figure from three data points.
    """
    known = [(day, r) for day, r in returns if r is not None]
    first = known[0][0] if known else None
    scale = Decimal(days_per_year).sqrt()
    out: list[Decimal | None] = []
    lo = hi = 0  # known[lo:hi] is the trailing window ending at `day`
    for day, value in returns:
        while hi < len(known) and known[hi][0] <= day:
            hi += 1
        while lo < hi and (day - known[lo][0]).days >= window_days:
            lo += 1
        if value is None or first is None or (day - first).days + 1 < window_days:
            out.append(None)
            continue
        deviation = sample_stdev([r for _d, r in known[lo:hi]])
        out.append(deviation * scale if deviation is not None else None)
    return out
