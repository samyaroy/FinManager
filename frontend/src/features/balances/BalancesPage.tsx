import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { AccountSparklines } from "./AccountSparklines";
import { AddSavingsAccountDialog } from "./AddSavingsAccountDialog";
import { BalanceHistoryChart } from "./BalanceHistoryChart";
import { RecordBalancesDialog } from "./RecordBalancesDialog";
import { isBelowFloor, useAccounts } from "@/api/queries/accounts";
import { useBalanceHistory } from "@/api/queries/balances";
import { savings } from "@/domain/categories/savings";
import { sum, zero } from "@/money/Money";
import { relativeTime } from "@/domain/freshness";

export default function BalancesPage() {
  const accounts = useAccounts();
  const history = useBalanceHistory();
  const rows = accounts.data ?? [];

  if (accounts.error) {
    return <ErrorState error={accounts.error} what="accounts" onRetry={() => accounts.refetch()} />;
  }

  const total = rows.length ? sum(rows.map((r) => r.balance)) : zero();
  const breaches = rows.filter(isBelowFloor);
  const lastUpdated = rows.length
    ? rows.reduce((a, b) => (a.lastUpdated > b.lastUpdated ? a : b)).lastUpdated
    : null;

  return (
    <>
      <FreshnessBar />
      <PageHeading
        title="Balances"
        subtitle="An append-only series, not a cell that gets overwritten"
        action={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <AddSavingsAccountDialog />
            <RecordBalancesDialog accounts={rows} />
          </div>
        }
      />

      <StatTiles
        tiles={[
          { label: "Total balance", value: <Amount value={total} compact />, sub: `${rows.length} accounts` },
          { label: "Below floor", value: String(breaches.length), sub: "Operating accounts only" },
          {
            label: "Dormant",
            value: String(rows.filter((r) => r.status === "dormant").length),
          },
          {
            label: "Last recorded",
            value: lastUpdated ? relativeTime(lastUpdated) : "—",
            sub: "Hand-entered",
          },
        ]}
      />

      <BalanceHistoryChart
        history={history.data ?? []}
        accounts={rows}
        isLoading={accounts.isLoading || history.isLoading}
      />

      <AccountSparklines
        accounts={rows}
        history={history.data ?? []}
        isLoading={accounts.isLoading || history.isLoading}
      />

      <SplitRow>
        {savings.notes && <NotesCard panel={savings.notes} />}
        <Card>
          <CardHeader title="Floor versus target" subtitle="The same column, opposite meanings" />
          <div className="px-4 py-3 flex flex-col gap-2.5 text-[11.5px] text-muted-foreground leading-relaxed">
            <p>
              <span className="font-medium text-foreground">A floor</span> belongs to an operating
              account — the balance standing instructions clear against. Dropping below it is a
              problem to fix this week.
            </p>
            <p>
              <span className="font-medium text-foreground">A target</span> belongs to an
              accumulating account. Being below it is the normal state of a fund still being built,
              and flagging it as a breach would train you to ignore the flag.
            </p>
            <p>
              The sheet used one column for both, which is why the emergency fund and the rent
              account looked equally alarming.
            </p>
          </div>
        </Card>
      </SplitRow>
    </>
  );
}
