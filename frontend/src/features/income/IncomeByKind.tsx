import { Card, CardHeader } from "@/ui/primitives/Card";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { BarSeries, type Bar } from "@/ui/charts/BarSeries";
import type { IncomeSummary } from "@/api/queries/income";

const ACCENT: Record<string, string> = {
  salary: "cat-savings",
  professional: "cat-deposits",
  interest: "cat-bonds",
  coupon: "cat-ppf",
  dividend: "cat-mf",
  reimbursement: "cat-other",
};

/** Income by kind and month by month, side by side (PRODUCT.md §6.1). */
export function IncomeByKind({
  summary,
  isLoading,
}: {
  summary?: IncomeSummary;
  isLoading: boolean;
}) {
  const kindBars: Bar[] =
    summary?.byKind.map((entry) => ({
      key: entry.kind,
      label: entry.label,
      value: entry.amount,
      accent: ACCENT[entry.kind] ?? "cat-other",
    })) ?? [];

  const monthBars: Bar[] =
    summary?.byMonth.map((entry) => ({
      key: entry.month,
      label: entry.label,
      value: entry.amount,
      accent: "cat-savings",
    })) ?? [];

  return (
    <div className="grid lg:grid-cols-2 gap-4 items-start">
      <Card>
        <CardHeader title="Income by kind" subtitle="Gross, this financial year" />
        <div className="px-4 py-3">
          {isLoading ? <Skeleton className="h-[180px] w-full" /> : <BarSeries bars={kindBars} />}
        </div>
      </Card>

      <Card>
        <CardHeader title="Month by month" subtitle="April to March" />
        <div className="px-4 py-3">
          {isLoading ? (
            <Skeleton className="h-[180px] w-full" />
          ) : (
            <BarSeries bars={monthBars} emptyLabel="Nothing logged in this financial year yet" />
          )}
        </div>
      </Card>
    </div>
  );
}
