import { Card, CardHeader } from "@/ui/primitives/Card";
import { DriftBars } from "@/ui/charts/DriftBars";
import { percentOf, sum, zero, type Money } from "@/money/Money";
import type { AllocationRow } from "@/domain/allocation";
import type { CategoryRowBase, SpreadDef } from "@/domain/categories/types";

/**
 * A spread chart reuses `DriftBars` without the target tick (DESIGN.md §9) —
 * a spread has no target, only a distribution.
 */
export function CategorySpread<R extends CategoryRowBase>({
  spread,
  rows,
}: {
  spread: SpreadDef<R>;
  rows: readonly R[];
}) {
  const groups = new Map<string, Money>();
  for (const row of rows) {
    const key = spread.groupBy(row);
    const current = groups.get(key);
    groups.set(key, current ? sum([current, spread.weightOf(row)]) : spread.weightOf(row));
  }

  const total = sum([...groups.values()]) ?? zero();
  const bars: AllocationRow[] = [...groups.entries()]
    .map(([label, value], index) => ({
      key: `spread-${index}`,
      label,
      current: value,
      actualPct: percentOf(value, total),
      targetPct: 0,
    }))
    .sort((a, b) => b.actualPct - a.actualPct);

  return (
    <Card>
      <CardHeader title={spread.title} subtitle={spread.subtitle} />
      <div className="px-4 py-3">
        <DriftBars rows={bars} showTarget={false} />
      </div>
    </Card>
  );
}
