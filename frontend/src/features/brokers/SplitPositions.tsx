import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { useSplitPositions } from "@/api/queries/holdings";
import { formatQuantity } from "@/money/Quantity";

/**
 * Instruments held at more than one broker, showing each leg and the blended
 * average cost. This is the number the sheet cannot produce (PRODUCT.md §5.3).
 */
export function SplitPositions() {
  const query = useSplitPositions();

  return (
    <Card>
      <CardHeader
        title="Split positions"
        subtitle="Held at more than one broker"
      />
      {query.isLoading ? (
        <TableSkeleton rows={4} columns={4} />
      ) : (query.data ?? []).length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-muted-foreground">
          No instrument is currently held at more than one broker.
        </p>
      ) : (
        <Table caption="Instruments split across brokers with their blended average cost">
          <THead>
            <tr>
              <TH>Instrument</TH>
              <TH>Leg</TH>
              <TH align="right">Qty</TH>
              <TH align="right">Avg cost</TH>
            </tr>
          </THead>
          <TBody>
            {query.data?.map((position) => (
              <TR key={position.instrument}>
                <TD>
                  <span className="font-medium">{position.instrument}</span>
                  {position.isin && (
                    <Badge variant="secondary" className="ml-2 font-mono text-[10px] normal-case tracking-normal">
                      {position.isin}
                    </Badge>
                  )}
                </TD>
                <TD>
                  <ul className="flex flex-col gap-0.5">
                    {position.legs.map((leg) => (
                      <li key={leg.broker} className="text-[11.5px] text-muted-foreground">
                        {leg.broker}
                      </li>
                    ))}
                    <li className="text-[11.5px] font-medium text-foreground">Blended</li>
                  </ul>
                </TD>
                <TD align="right" mono>
                  <ul className="flex flex-col gap-0.5">
                    {position.legs.map((leg) => (
                      <li key={leg.broker} className="text-muted-foreground">
                        {formatQuantity(leg.quantity, 4)}
                      </li>
                    ))}
                    <li className="font-medium">{formatQuantity(position.totalQuantity, 4)}</li>
                  </ul>
                </TD>
                <TD align="right" mono>
                  <ul className="flex flex-col gap-0.5">
                    {position.legs.map((leg) => (
                      <li key={leg.broker} className="text-muted-foreground">
                        <Amount value={leg.averageCost} blurable={false} />
                      </li>
                    ))}
                    <li className="font-medium">
                      <Amount value={position.blendedAverageCost} blurable={false} />
                    </li>
                  </ul>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <CardFooter>
        A per-broker view shows two unrelated average costs for the same stock. The blended figure
        is the one that matters for a sale, and no spreadsheet built per-broker can produce it.
      </CardFooter>
    </Card>
  );
}
