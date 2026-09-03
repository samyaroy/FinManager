import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { Weight } from "@/ui/money/Weight";
import type { Money } from "@/money/Money";

export type BrokerRow = {
  id: string;
  platform: string;
  type: string;
  depositoryRef: string;
  positions: number;
  invested: Money;
  current: Money;
  pnl: Money;
  sharePct: number;
};

/** The same positions pivoted by custodian (PRODUCT.md §5.3). */
export function BrokerRollupTable({
  rows,
  isLoading,
}: {
  rows: readonly BrokerRow[];
  isLoading: boolean;
}) {
  if (isLoading) return <TableSkeleton rows={6} columns={7} />;

  return (
    <Table caption="Positions pivoted by custodian">
      <THead>
        <tr>
          <TH>Platform</TH>
          <TH>Type</TH>
          <TH className="hidden md:table-cell">Depository reference</TH>
          <TH align="right">Positions</TH>
          <TH align="right">Invested</TH>
          <TH align="right">Current</TH>
          <TH align="right">P&L</TH>
          <TH align="right">Share</TH>
        </tr>
      </THead>
      <TBody>
        {rows.map((row) => (
          <TR key={row.id}>
            <TD className="font-medium">{row.platform}</TD>
            <TD>
              <Badge variant="secondary">{row.type}</Badge>
            </TD>
            <TD mono className="hidden md:table-cell text-muted-foreground text-[11.5px]">
              {row.depositoryRef}
            </TD>
            <TD align="right" mono>
              {row.positions}
            </TD>
            <TD align="right" mono>
              <Amount value={row.invested} compact />
            </TD>
            <TD align="right" mono>
              <Amount value={row.current} compact />
            </TD>
            <TD align="right" mono>
              <Delta value={row.pnl} compact />
            </TD>
            <TD align="right" mono>
              <Weight pct={row.sharePct} showBar />
            </TD>
          </TR>
        ))}
      </TBody>
    </Table>
  );
}
