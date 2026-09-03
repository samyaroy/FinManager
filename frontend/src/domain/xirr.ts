/**
 * Client-side XIRR — a *preview* only. The server's figure is canonical
 * (FRONTEND_STRUCTURE.md). This exists so a category page can show a plausible
 * return before the analytics round-trip lands, not so two implementations can
 * disagree in production.
 */

export type CashFlow = {
  /** ISO date. */
  readonly date: string;
  /** Negative for money out (a purchase), positive for money in (a sale, a coupon). */
  readonly amount: number;
};

const DAYS_PER_YEAR = 365;
const MAX_ITERATIONS = 80;
const TOLERANCE = 1e-7;

/** Net present value of a flow series at annual rate `rate`. */
function npv(flows: readonly CashFlow[], rate: number, t0: number): number {
  return flows.reduce((acc, f) => {
    const years = (new Date(f.date).getTime() - t0) / (86_400_000 * DAYS_PER_YEAR);
    return acc + f.amount / Math.pow(1 + rate, years);
  }, 0);
}

/**
 * Returns the annualised rate as a percentage, or null when the series cannot
 * produce one — fewer than two flows, or no sign change, which means there is
 * no rate that zeroes the NPV. Null renders as `—`, never as 0%.
 */
export function xirr(flows: readonly CashFlow[]): number | null {
  if (flows.length < 2) return null;
  const hasInflow = flows.some((f) => f.amount > 0);
  const hasOutflow = flows.some((f) => f.amount < 0);
  if (!hasInflow || !hasOutflow) return null;

  const sorted = [...flows].sort((a, b) => a.date.localeCompare(b.date));
  const t0 = new Date(sorted[0].date).getTime();

  // Bisection: slower than Newton–Raphson but it cannot diverge, and this is a
  // preview computed once per page, not in a loop.
  let low = -0.9999;
  let high = 10;
  let fLow = npv(sorted, low, t0);
  let fHigh = npv(sorted, high, t0);
  if (fLow * fHigh > 0) return null;

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const mid = (low + high) / 2;
    const fMid = npv(sorted, mid, t0);
    if (Math.abs(fMid) < TOLERANCE) return mid * 100;
    if (fLow * fMid < 0) {
      high = mid;
      fHigh = fMid;
    } else {
      low = mid;
      fLow = fMid;
    }
  }
  void fHigh;
  return ((low + high) / 2) * 100;
}
