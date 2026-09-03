import { Link } from "react-router-dom";
import { Card, CardHeader } from "@/ui/primitives/Card";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { Delta, DeltaPct } from "@/ui/money/Delta";
import { Weight } from "@/ui/money/Weight";
import { Disclaimer, SplitRow } from "@/ui/layout/Panels";
import { FreshnessBar } from "./FreshnessBar";
import { NetWorthHero } from "./NetWorthHero";
import { AllocationDrift } from "./AllocationDrift";
import { AttentionRail } from "./AttentionRail";
import { useAllocation, useNetWorth, useTrend } from "@/api/queries/networth";
import { getCategory } from "@/domain/categories/registry";
import { percentOf } from "@/money/Money";
import { formatPercent } from "@/money/format";

/** The landing screen: where do I stand, in one viewport (PRODUCT.md §5.1). */
export default function NetWorthPage() {
  const netWorth = useNetWorth();
  const trend = useTrend();
  const allocation = useAllocation();

  if (netWorth.error) {
    return <ErrorState error={netWorth.error} what="your net worth" onRetry={() => netWorth.refetch()} />;
  }

  return (
    <>
      <FreshnessBar />

      <NetWorthHero
        netWorth={netWorth.data}
        trend={trend.data}
        isLoading={netWorth.isLoading || trend.isLoading}
      />

      <SplitRow>
        <AllocationDrift
          entries={allocation.data}
          investableTotal={netWorth.data?.investable}
          isLoading={allocation.isLoading || netWorth.isLoading}
        />
        <AttentionRail />
      </SplitRow>

      <Card>
        <CardHeader
          title="Category performance"
          subtitle="Invested, current, gain, day change and weight per category"
        />
        {allocation.isLoading || !netWorth.data ? (
          <TableSkeleton rows={10} columns={7} />
        ) : (
          <Table caption="Performance by category">
            <THead>
              <tr>
                <TH>Category</TH>
                <TH align="right">Invested</TH>
                <TH align="right">Current</TH>
                <TH align="right">Gain</TH>
                <TH align="right">Return</TH>
                <TH align="right" className="hidden md:table-cell">Day change</TH>
                <TH align="right" className="hidden md:table-cell">XIRR</TH>
                <TH align="right">Weight</TH>
              </tr>
            </THead>
            <TBody>
              {allocation.data?.map((entry) => {
                const view = getCategory(entry.key);
                return (
                  <TR key={entry.key}>
                    <TD>
                      <Link
                        to={`/networth/category/${entry.key}`}
                        className="inline-flex items-center gap-2 hover:text-primary transition-colors"
                      >
                        <i
                          aria-hidden
                          className="size-[7px] rounded-[2px] shrink-0"
                          style={{ background: `var(--${view?.accent ?? "ink-2"})` }}
                        />
                        {entry.label}
                      </Link>
                    </TD>
                    <TD align="right" mono>
                      <Amount value={entry.invested} compact />
                    </TD>
                    <TD align="right" mono>
                      <Amount value={entry.current} compact />
                    </TD>
                    <TD align="right" mono>
                      <Delta value={entry.gain} compact />
                    </TD>
                    <TD align="right" mono>
                      <DeltaPct pct={entry.gainPct} />
                    </TD>
                    <TD align="right" mono className="hidden md:table-cell">
                      <Delta value={entry.dayChange} compact />
                    </TD>
                    <TD align="right" mono className="hidden md:table-cell">
                      {entry.xirrPct === null ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        formatPercent(entry.xirrPct)
                      )}
                    </TD>
                    <TD align="right" mono>
                      <Weight pct={percentOf(entry.current, netWorth.data!.investable)} />
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>

      <Disclaimer>
        Free price sources are delayed; only crypto is genuinely live. Tax figures elsewhere in
        this app are estimates on rules that change every Budget — check them with a CA. Nothing
        here is a recommendation to buy, sell or hold.
      </Disclaimer>
    </>
  );
}
