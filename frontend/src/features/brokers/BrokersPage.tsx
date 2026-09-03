import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { PageHeading, SplitRow } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { BrokerRollupTable } from "./BrokerRollupTable";
import { SplitPositions } from "./SplitPositions";
import { useBrokerRollup, useHoldings, useReconciliation } from "@/api/queries/holdings";
import { isValidIsin } from "@/domain/isin";

export default function BrokersPage() {
  const rollup = useBrokerRollup();
  const reconciliation = useReconciliation();
  const holdings = useHoldings();

  if (rollup.error) {
    return <ErrorState error={rollup.error} what="broker data" onRetry={() => rollup.refetch()} />;
  }

  const rows = holdings.data ?? [];
  const valid = rows.filter((r) => r.instrument.isin && isValidIsin(r.instrument.isin)).length;
  const missing = rows.filter((r) => r.instrument.isinStatus === "unresolved").length;
  const notApplicable = rows.filter((r) => r.instrument.isinStatus === "not_applicable").length;

  return (
    <>
      <FreshnessBar />
      <PageHeading title="Brokers" subtitle="The same positions, pivoted by custodian" />

      <Card>
        <CardHeader title="By platform" subtitle={`${rollup.data?.length ?? 0} custodians`} />
        <BrokerRollupTable rows={rollup.data ?? []} isLoading={rollup.isLoading} />
      </Card>

      <SplitPositions />

      <SplitRow>
        <Card>
          <CardHeader
            title="Reconciliation"
            subtitle="Ledger totals against the old sheet's summary page"
          />
          {reconciliation.isLoading ? (
            <TableSkeleton rows={6} columns={4} />
          ) : (
            <Table caption="Ledger against sheet, by category">
              <THead>
                <tr>
                  <TH>Category</TH>
                  <TH align="right">Ledger</TH>
                  <TH align="right">Sheet</TH>
                  <TH align="right">Ratio</TH>
                </tr>
              </THead>
              <TBody>
                {reconciliation.data?.map((row) => {
                  const agrees = Math.abs(row.ratio - 1) < 0.005;
                  return (
                    <TR key={row.categoryKey}>
                      <TD>{row.label}</TD>
                      <TD align="right" mono>
                        <Amount value={row.ledger} compact />
                      </TD>
                      <TD align="right" mono>
                        <Amount value={row.sheet} compact />
                      </TD>
                      <TD align="right" mono>
                        <Badge variant={agrees ? "secondary" : "brass"}>
                          {row.ratio.toFixed(3)}×
                        </Badge>
                      </TD>
                    </TR>
                  );
                })}
              </TBody>
            </Table>
          )}
          <CardFooter>
            A ratio above 1.00 usually means the sheet recorded the amount invested where the
            ledger now knows the current value. This panel exists to make import discrepancies
            visible rather than inherited.
          </CardFooter>
        </Card>

        <Card>
          <CardHeader title="Identifier health" subtitle="ISINs on file" />
          <ul className="divide-y divide-border-soft">
            <HealthRow
              label="Valid ISINs"
              value={valid}
              detail="Check digit verified against ISO 6166."
            />
            <HealthRow
              label="Unresolved"
              value={missing}
              detail="Renders as a resolve button in the cell, never as a blank."
              tone="attention"
            />
            <HealthRow
              label="Legitimately none"
              value={notApplicable}
              detail="Crypto tokens have no ISO 6166 identifier and never will."
            />
          </ul>
          <CardFooter>
            A missing identifier and an inapplicable one look identical in a spreadsheet. They are
            different problems, and only one of them is a problem.
          </CardFooter>
        </Card>
      </SplitRow>
    </>
  );
}

function HealthRow({
  label,
  value,
  detail,
  tone,
}: {
  label: string;
  value: number;
  detail: string;
  tone?: "attention";
}) {
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="font-mono text-[19px] tabular-nums w-9 shrink-0">{value}</span>
      <div className="min-w-0">
        <p className="text-[12.5px] font-medium">
          {label}
          {tone === "attention" && value > 0 && (
            <Badge variant="brass" className="ml-2">
              Action
            </Badge>
          )}
        </p>
        <p className="text-[11.5px] text-muted-foreground leading-relaxed">{detail}</p>
      </div>
    </li>
  );
}
