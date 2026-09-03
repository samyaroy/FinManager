import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { LadderChart, type LadderRow } from "@/ui/charts/LadderChart";
import { getCategory } from "@/domain/categories/registry";
import { formatMoney } from "@/money/format";
import { sum, zero } from "@/money/Money";
import type { CalendarEvent } from "@/api/queries/calendar";

/** Money in: bar length is time to maturity (PRODUCT.md §5.7). */
export function MaturityLadder({
  events,
  isLoading,
}: {
  events: readonly CalendarEvent[];
  isLoading: boolean;
}) {
  const rows: LadderRow[] = events.map((event) => ({
    id: event.id,
    title: event.title,
    subtitle: event.subtitle,
    date: event.date,
    amount: event.amount,
    terms: event.terms,
    accent: getCategory(event.categoryKey)?.accent ?? "ink-2",
  }));

  const total = events.length ? sum(events.map((e) => e.amount)) : zero();

  return (
    <Card>
      <CardHeader title="Money in" subtitle="Maturity ladder — the next twelve months" />
      <div className="px-4 py-3">
        {isLoading ? <Skeleton className="h-[220px] w-full" /> : <LadderChart rows={rows} />}
      </div>
      <CardFooter>
        {formatMoney(total)} lands across {events.length} instruments. Nothing rolls over on its
        own — a matured deposit sits in a savings account until you move it.
      </CardFooter>
    </Card>
  );
}
