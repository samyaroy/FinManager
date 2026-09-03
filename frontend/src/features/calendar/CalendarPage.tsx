import { StatTiles } from "@/ui/primitives/StatTile";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { PageHeading } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { MaturityLadder } from "./MaturityLadder";
import { ObligationList } from "./ObligationList";
import { useCalendar } from "@/api/queries/calendar";
import { subtract, sum, zero } from "@/money/Money";
import { useNow } from "@/lib/useNow";

/**
 * Maturity dates were inert text on four different pages in the sheet. Here they
 * share one clock with renewals and tax instalments (PRODUCT.md §1).
 */
export default function CalendarPage() {
  const query = useCalendar();
  const now = useNow();
  const events = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} what="the calendar" onRetry={() => query.refetch()} />;
  }

  const horizon = now + 365 * 86_400_000;
  const inWindow = events.filter((e) => new Date(e.date).getTime() <= horizon);
  const inflows = inWindow.filter((e) => e.direction === "in");
  const outflows = inWindow.filter((e) => e.direction === "out");

  const totalIn = inflows.length ? sum(inflows.map((e) => e.amount)) : zero();
  const totalOut = outflows.length ? sum(outflows.map((e) => e.amount)) : zero();
  const next90 = inWindow.filter(
    (e) => new Date(e.date).getTime() <= now + 90 * 86_400_000,
  );

  return (
    <>
      <FreshnessBar />
      <PageHeading
        title="Calendar"
        subtitle="What matures when, what renews when, what tax is due when"
      />

      <StatTiles
        tiles={[
          { label: "Money in", value: <Amount value={totalIn} compact />, sub: `${inflows.length} maturities` },
          { label: "Money out", value: <Amount value={totalOut} compact />, sub: `${outflows.length} obligations` },
          {
            label: "Net",
            value: <Delta value={subtract(totalIn, totalOut)} compact />,
            sub: "Over twelve months",
          },
          { label: "Next 90 days", value: String(next90.length), sub: "Events either way" },
        ]}
      />

      <MaturityLadder events={inflows} isLoading={query.isLoading} />
      <ObligationList events={outflows} isLoading={query.isLoading} />
    </>
  );
}
