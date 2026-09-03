import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { DriftBars } from "@/ui/charts/DriftBars";
import { buildAllocationRows, totalRebalanceAmount } from "@/domain/allocation";
import { formatMoney } from "@/money/format";
import type { AllocationEntry } from "@/api/queries/networth";
import type { Money } from "@/money/Money";

/**
 * One row per category: actual weight as a filled bar, target as a brass tick,
 * signed drift chip, sorted by absolute drift. The footer states the total
 * rupees a full rebalance would move (PRODUCT.md §5.1).
 *
 * `buildAllocationRows` filters to targeted categories by type, so vehicles and
 * policies cannot appear here even by accident.
 */
export function AllocationDrift({
  entries,
  investableTotal,
  isLoading,
}: {
  entries?: AllocationEntry[];
  investableTotal?: Money;
  isLoading: boolean;
}) {
  if (isLoading || !entries || !investableTotal) {
    return (
      <Card>
        <CardHeader title="Allocation drift" subtitle="Actual weight against target" />
        <div className="p-4 flex flex-col gap-2">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-[19px] w-full" />
          ))}
        </div>
      </Card>
    );
  }

  const rows = buildAllocationRows(entries, investableTotal);
  const rebalance = totalRebalanceAmount(rows, investableTotal);

  return (
    <Card>
      <CardHeader
        title="Allocation drift"
        subtitle="Sorted by distance from target · brass tick marks the target"
      />
      <div className="px-4 py-3">
        <DriftBars rows={rows} />
      </div>
      <CardFooter>
        A full rebalance would move {formatMoney(rebalance)}. Drift is shown by magnitude, not
        direction — over-target is not good and under-target is not bad.
      </CardFooter>
    </Card>
  );
}
