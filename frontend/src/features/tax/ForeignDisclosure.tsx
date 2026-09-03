import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { useForeignAssets } from "@/api/queries/tax";
import { useFY } from "@/app/FYProvider";
import { scheduleFACalendarYear } from "@/domain/financialYear";
import { formatDate } from "@/money/format";

/**
 * Schedule FA runs on the calendar year while everything else is Apr–Mar, so the
 * heading says so explicitly rather than letting the reader assume (DESIGN.md §8.4).
 */
export function ForeignDisclosure() {
  const { fy } = useFY();
  const cy = scheduleFACalendarYear(fy);
  const query = useForeignAssets(cy.year);

  return (
    <Card>
      <CardHeader
        title="Foreign asset disclosure"
        subtitle={`Schedule FA · calendar year ${cy.year} (1 Jan – 31 Dec), not the financial year`}
        action={<Badge variant="brass">Calendar year</Badge>}
      />
      {query.isLoading ? (
        <TableSkeleton rows={6} columns={5} />
      ) : (
        <Table caption={`Foreign assets held during calendar year ${cy.year}`}>
          <THead>
            <tr>
              <TH>Asset</TH>
              <TH className="hidden md:table-cell">Custodian</TH>
              <TH align="right">Acquired</TH>
              <TH align="right">Peak value</TH>
              <TH align="right">Closing value</TH>
              <TH align="right" className="hidden md:table-cell">Income</TH>
            </tr>
          </THead>
          <TBody>
            {query.data?.map((asset) => (
              <TR key={asset.id}>
                <TD>
                  <span className="font-medium">{asset.asset}</span>
                  <span className="block text-[11px] text-muted-foreground">{asset.country}</span>
                </TD>
                <TD className="hidden md:table-cell text-muted-foreground">{asset.custodian}</TD>
                <TD align="right" mono>
                  {formatDate(asset.acquired)}
                </TD>
                <TD align="right" mono>
                  <Amount value={asset.peakValue} compact />
                </TD>
                <TD align="right" mono>
                  <Amount value={asset.closingValue} compact />
                </TD>
                <TD align="right" mono className="hidden md:table-cell">
                  <Amount value={asset.incomeAccrued} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <CardFooter>
        <span className="block">
          Schedule FA is not value-gated — a single foreign share triggers it. Holding any foreign
          asset means filing ITR-2 rather than ITR-1, and Form 67 must be filed before the return
          or the foreign tax credit is forfeited entirely.
        </span>
      </CardFooter>
    </Card>
  );
}
