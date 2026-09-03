import { useMemo } from "react";
import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { StackedArea, type BandPoint } from "@/ui/charts/StackedArea";
import type { Account } from "@/api/queries/accounts";
import type { BalancePoint } from "@/api/queries/balances";
import { toNumber } from "@/money/Money";

/**
 * Twelve months of monthly snapshots as a stacked band chart, split into the
 * dominant account and everything else, with a total line on top.
 *
 * Two bands, not nine slivers — nine accounts stacked would be unreadable
 * (DESIGN.md §9).
 */
export function BalanceHistoryChart({
  history,
  accounts,
  isLoading,
}: {
  history: readonly BalancePoint[];
  accounts: readonly Account[];
  isLoading: boolean;
}) {
  const { points, dominant } = useMemo(() => {
    if (accounts.length === 0 || history.length === 0) {
      return { points: [] as BandPoint[], dominant: null as Account | null };
    }
    const top = accounts.reduce((a, b) => (a.balance.minor > b.balance.minor ? a : b));
    const months = [...new Set(history.map((point) => point.month))].sort();

    return {
      dominant: top,
      points: months.map((month) => {
        const inMonth = history.filter((point) => point.month === month);
        const dominantValue = inMonth
          .filter((point) => point.accountId === top.id)
          .reduce((sum, point) => sum + toNumber(point.balance), 0);
        const restValue = inMonth
          .filter((point) => point.accountId !== top.id)
          .reduce((sum, point) => sum + toNumber(point.balance), 0);
        return {
          label: new Date(`${month}-01`).toLocaleDateString("en-IN", { month: "short" }),
          dominant: dominantValue,
          rest: restValue,
        };
      }),
    };
  }, [history, accounts]);

  return (
    <Card>
      <CardHeader
        title="Total savings balance"
        subtitle="Twelve monthly snapshots"
      />
      <div className="px-4 py-3">
        {isLoading ? (
          <Skeleton className="h-[190px] w-full" />
        ) : (
          <StackedArea
            points={points}
            dominantLabel={dominant?.nickname ?? "Largest account"}
            restLabel="Everything else"
          />
        )}
      </div>
      <CardFooter>
        Each recording appends a snapshot rather than overwriting the previous one. A balance held
        in a single cell has no history to draw.
      </CardFooter>
    </Card>
  );
}
