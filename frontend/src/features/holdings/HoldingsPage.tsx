import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { Button } from "@/ui/primitives/Button";
import { Input } from "@/ui/primitives/Field";
import { EmptyState, ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { PageHeading } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { HoldingsTable } from "./HoldingsTable";
import { useHoldingFilters } from "./useHoldingFilters";
import { useHoldings } from "@/api/queries/holdings";
import { subtract, sum, zero } from "@/money/Money";
import { cn } from "@/lib/cn";

export default function HoldingsPage() {
  const holdings = useHoldings();
  const rows = holdings.data ?? [];
  const { broker, setBroker, brokers, query, setQuery, filtered } = useHoldingFilters(rows);

  if (holdings.error) {
    return <ErrorState error={holdings.error} what="holdings" onRetry={() => holdings.refetch()} />;
  }

  const marketValue = rows.length ? sum(rows.map((r) => r.valueInr)) : zero();
  const invested = rows.length ? sum(rows.map((r) => r.invested)) : zero();
  const dayChange = rows.length ? sum(rows.map((r) => r.dayChange)) : zero();
  const currencies = new Set(rows.map((r) => r.instrument.currency));

  return (
    <>
      <FreshnessBar />
      <PageHeading title="Holdings" subtitle="Every priced position, grouped by asset class" />

      <StatTiles
        tiles={[
          { label: "Positions", value: String(rows.length), sub: `${new Set(rows.map((r) => r.broker)).size} brokers` },
          { label: "Market value", value: <Amount value={marketValue} compact /> },
          {
            label: "Unrealised",
            value: <Delta value={subtract(marketValue, invested)} compact />,
            sub: "Against cost basis from the ledger",
          },
          { label: "Day change", value: <Delta value={dayChange} compact />, sub: "Delayed and live feeds" },
          { label: "Currencies", value: String(currencies.size), sub: [...currencies].join(", ") },
        ]}
      />

      <Card>
        <CardHeader
          title="All positions"
          subtitle={`${filtered.length} of ${rows.length} shown`}
          action={
            <div className="flex flex-wrap items-center gap-1.5">
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Name, ticker or ISIN"
                className="h-7 w-[190px] text-[12px]"
                aria-label="Filter positions"
              />
              {brokers.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  variant="outline"
                  onClick={() => setBroker(name)}
                  className={cn(
                    "h-7",
                    broker === name && "bg-accent text-accent-foreground border-primary/45",
                  )}
                >
                  {name === "all" ? "All brokers" : name}
                </Button>
              ))}
            </div>
          }
        />
        {!holdings.isLoading && filtered.length === 0 ? (
          <EmptyState
            headline={rows.length === 0 ? "No transactions yet" : "Nothing matches that filter"}
            detail={
              rows.length === 0
                ? "Holdings are derived from the transaction ledger, so they appear once transactions exist. Import a broker CSV, upload a CAS, or add a transaction by hand."
                : "Try a different broker, or clear the search."
            }
            actionLabel={rows.length === 0 ? "Import transactions" : undefined}
          />
        ) : (
          <HoldingsTable holdings={filtered} isLoading={holdings.isLoading} />
        )}
      </Card>
    </>
  );
}
