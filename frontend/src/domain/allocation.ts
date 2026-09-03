/**
 * Allocation weights, drift and rebalance deltas.
 *
 * Principle 3 (PRODUCT.md §2): depreciating and protective assets stay out of
 * the allocation maths — a car in the denominator distorts every other sleeve.
 * That is enforced here by the type, not by remembering to filter: `driftOf`
 * only accepts a `TargetedAllocation`, and a vehicle category can only ever
 * declare an `UntargetedAllocation`. DESIGN.md §11 asks for exactly this.
 */

import { percentOf, subtract, multiply, money, type Money } from "@/money/Money";

export type TargetedAllocation = {
  readonly targeted: true;
  /** Intended share of investable net worth, in percent. */
  readonly targetPct: number;
};

export type UntargetedAllocation = {
  readonly targeted: false;
  /** Shown in the UI where a target would otherwise sit, so the gap is explained. */
  readonly reason: string;
};

export type AllocationPolicy = TargetedAllocation | UntargetedAllocation;

export function isTargeted(policy: AllocationPolicy): policy is TargetedAllocation {
  return policy.targeted;
}

export type AllocationRow = {
  readonly key: string;
  readonly label: string;
  readonly current: Money;
  readonly actualPct: number;
  readonly targetPct: number;
};

/** The fixed axis ceiling, so bars are comparable across renders. DESIGN.md §6. */
export const SCALE_MAX = 50;

/**
 * Build the drift table from targeted categories only, sorted by absolute drift
 * as PRODUCT.md §5.1 specifies.
 */
export function buildAllocationRows(
  entries: readonly {
    key: string;
    label: string;
    current: Money;
    allocation: AllocationPolicy;
  }[],
  investableTotal: Money,
): AllocationRow[] {
  return entries
    .filter((e): e is typeof e & { allocation: TargetedAllocation } => isTargeted(e.allocation))
    .map((e) => ({
      key: e.key,
      label: e.label,
      current: e.current,
      actualPct: percentOf(e.current, investableTotal),
      targetPct: e.allocation.targetPct,
    }))
    .sort((a, b) => Math.abs(b.actualPct - b.targetPct) - Math.abs(a.actualPct - a.targetPct));
}

/** Signed drift in percentage points. Positive is over-target. */
export function driftOf(row: AllocationRow): number {
  return row.actualPct - row.targetPct;
}

/**
 * The rupees this sleeve is away from its target. Positive means sell/stop
 * adding; negative means it needs money.
 */
export function rebalanceDelta(row: AllocationRow, investableTotal: Money): Money {
  const target = multiply(investableTotal, row.targetPct / 100);
  return subtract(row.current, target);
}

/**
 * Total rupees a full rebalance would move — the footer figure under the drift
 * chart. Buys and sells net out, so we halve the gross movement.
 */
export function totalRebalanceAmount(rows: readonly AllocationRow[], investableTotal: Money): Money {
  const gross = rows.reduce((acc, row) => {
    const delta = rebalanceDelta(row, investableTotal);
    return acc + Math.abs(Number(delta.minor));
  }, 0);
  return money((gross / 2 / 10_000).toFixed(4), "INR");
}

/**
 * Drift magnitude bands. Deliberately *not* gain/loss colours — over-target is
 * not "good" and under-target is not "bad" (DESIGN.md §6, §11).
 */
export type DriftBand = "notable" | "slight" | "quiet";

export function driftBand(pp: number): DriftBand {
  const magnitude = Math.abs(pp);
  if (magnitude >= 1.5) return "notable";
  if (magnitude >= 0.5) return "slight";
  return "quiet";
}

/** The single largest gap, for the Needs-attention rail. */
export function largestGap(rows: readonly AllocationRow[]): AllocationRow | null {
  if (rows.length === 0) return null;
  return rows.reduce((worst, row) =>
    Math.abs(driftOf(row)) > Math.abs(driftOf(worst)) ? row : worst,
  );
}
