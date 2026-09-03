import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { FreshnessMark } from "@/ui/money/FreshnessMark";
import { CellView } from "@/ui/money/CellView";
import { isin as isinCell } from "@/domain/categories/cells";
import { ASSET_CLASS_LABEL, type Holding } from "@/domain/instrument";
import { SOURCE_LABEL, relativeTime } from "@/domain/freshness";
import { formatQuantity } from "@/money/Quantity";

/**
 * Every priced position in one table, grouped by asset class with a group
 * header naming the source and its latency (PRODUCT.md §5.2).
 */
export function HoldingsTable({
  holdings,
  isLoading,
}: {
  holdings: readonly Holding[];
  isLoading: boolean;
}) {
  if (isLoading) return <TableSkeleton rows={10} columns={9} />;

  const groups = new Map<string, Holding[]>();
  for (const holding of holdings) {
    const key = holding.instrument.assetClass;
    groups.set(key, [...(groups.get(key) ?? []), holding]);
  }

  return (
    <Table caption="All priced positions grouped by asset class">
      <THead>
        <tr>
          <TH>Instrument</TH>
          <TH>ISIN</TH>
          <TH className="hidden md:table-cell">Broker</TH>
          <TH align="right">Qty</TH>
          <TH align="right" className="hidden md:table-cell">Avg cost</TH>
          <TH align="right">Price</TH>
          <TH align="right">Value ₹</TH>
          <TH align="right">P&L</TH>
          <TH align="right" className="hidden md:table-cell">Day</TH>
        </tr>
      </THead>

      {[...groups.entries()].map(([assetClass, rows]) => {
        // The group header names the source and how far behind it runs, so a
        // whole band of numbers carries its latency without repeating it.
        const source = rows[0].price.source;
        const provider = rows[0].price.provider;
        return (
          <TBody key={assetClass}>
            <tr className="bg-secondary/70">
              <th
                scope="colgroup"
                colSpan={9}
                className="px-3 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-2 border-y border-border-soft"
              >
                <span className="flex items-center gap-2">
                  {ASSET_CLASS_LABEL[assetClass as keyof typeof ASSET_CLASS_LABEL] ?? assetClass}
                  <span className="font-normal normal-case tracking-normal text-muted-foreground inline-flex items-center gap-1.5">
                    <FreshnessMark source={source} asOf={rows[0].price.asOf} />
                    {provider} · {SOURCE_LABEL[source].toLowerCase()}, {relativeTime(rows[0].price.asOf)}
                  </span>
                </span>
              </th>
            </tr>

            {rows.map((holding) => (
              <TR key={holding.id}>
                <TD className="min-w-[180px]">
                  <span className="inline-flex items-center gap-1.5">
                    <FreshnessMark source={holding.price.source} asOf={holding.price.asOf} />
                    <span className="min-w-0">
                      <span className="font-medium">{holding.instrument.ticker}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {holding.instrument.name}
                      </span>
                    </span>
                  </span>
                </TD>
                <TD>
                  <CellView cell={isinCell(holding.instrument.isin, holding.instrument.isinStatus)} />
                </TD>
                <TD className="hidden md:table-cell">{holding.broker}</TD>
                <TD align="right" mono>
                  {formatQuantity(holding.quantity, holding.instrument.currency === "INR" ? 8 : 8)}
                </TD>
                <TD align="right" mono className="hidden md:table-cell">
                  <Amount value={holding.averageCost} blurable={false} />
                </TD>
                <TD align="right" mono>
                  <Amount value={holding.price.value} blurable={false} />
                </TD>
                <TD align="right" mono>
                  <span className="inline-flex items-baseline gap-1.5 justify-end">
                    <Amount value={holding.valueInr} />
                    {holding.instrument.currency !== "INR" && (
                      <span className="text-[11px] text-muted-foreground">
                        <Amount value={holding.valueNative} blurable={false} />
                      </span>
                    )}
                  </span>
                </TD>
                <TD align="right" mono>
                  <Delta value={holding.unrealised} pct={holding.unrealisedPct} />
                </TD>
                <TD align="right" mono className="hidden md:table-cell">
                  <Delta value={holding.dayChange} pct={holding.dayChangePct} />
                </TD>
              </TR>
            ))}
          </TBody>
        );
      })}
    </Table>
  );
}
