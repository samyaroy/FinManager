import { useState } from "react";
import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Button } from "@/ui/primitives/Button";
import { EmptyState, ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { PageHeading } from "@/ui/layout/Panels";
import { FYSelector } from "./FYSelector";
import { LogIncomeDialog } from "./LogIncomeDialog";
import { INCOME_KIND_LABEL, useIncomeLog } from "@/api/queries/income";
import { useFY } from "@/app/FYProvider";
import { formatDate } from "@/money/format";
import { cn } from "@/lib/cn";

type OriginFilter = "all" | "auto" | "manual";

/** The ledger, newest first. `origin` is the most important column here. */
export default function IncomeLogPage() {
  const { fy } = useFY();
  const query = useIncomeLog(fy.label);
  const [origin, setOrigin] = useState<OriginFilter>("all");

  if (query.error) {
    return <ErrorState error={query.error} what="the income log" onRetry={() => query.refetch()} />;
  }

  const rows = (query.data ?? []).filter((row) => origin === "all" || row.origin === origin);
  const autoCount = (query.data ?? []).filter((r) => r.origin === "auto").length;

  return (
    <>
      <PageHeading
        title="Income log"
        subtitle={`${fy.label} · newest first`}
        action={
          <div className="flex items-center gap-2">
            <FYSelector />
            <LogIncomeDialog />
          </div>
        }
      />

      <Card>
        <CardHeader
          title="Entries"
          subtitle={`${rows.length} shown · ${autoCount} posted automatically`}
          action={
            <div className="flex gap-1.5">
              {(["all", "auto", "manual"] as const).map((value) => (
                <Button
                  key={value}
                  size="sm"
                  variant="outline"
                  onClick={() => setOrigin(value)}
                  className={cn(
                    "h-7 capitalize",
                    origin === value && "bg-accent text-accent-foreground border-primary/45",
                  )}
                >
                  {value}
                </Button>
              ))}
            </div>
          }
        />

        {query.isLoading ? (
          <TableSkeleton rows={10} columns={8} />
        ) : rows.length === 0 ? (
          <EmptyState
            headline="Nothing logged in this financial year"
            detail="Salary, reimbursements and professional fees are logged by hand. Interest, coupons and dividends post themselves from instruments already in the portfolio, so those appear as soon as a schedule exists."
            actionLabel="Log income"
          />
        ) : (
          <Table caption="Income entries for the selected financial year">
            <THead>
              <tr>
                <TH>Date</TH>
                <TH>Source</TH>
                <TH>Kind</TH>
                <TH className="hidden md:table-cell">Payer</TH>
                <TH>Origin</TH>
                <TH align="right">Gross</TH>
                <TH align="right">TDS</TH>
                <TH align="right">Net</TH>
                <TH>Taxable</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.id}>
                  <TD mono>{formatDate(row.date)}</TD>
                  <TD>{row.source}</TD>
                  <TD>
                    <Badge variant="secondary">{INCOME_KIND_LABEL[row.kind]}</Badge>
                  </TD>
                  <TD className="hidden md:table-cell text-muted-foreground">{row.payer}</TD>
                  <TD>
                    {/* Without this tag a coupon gets entered twice and both
                        entries look legitimate. PRODUCT.md §6.2. */}
                    <Badge variant={row.origin === "auto" ? "accent" : "secondary"}>
                      {row.origin}
                    </Badge>
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.gross} />
                  </TD>
                  <TD align="right" mono>
                    {row.tds.minor === 0n ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span>
                        <Amount value={row.tds} />
                        {row.tdsSection && (
                          <span className="ml-1 text-[10px] text-muted-foreground">
                            {row.tdsSection}
                          </span>
                        )}
                      </span>
                    )}
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.net} />
                  </TD>
                  <TD>
                    {row.taxable ? (
                      <Badge variant="outline">Taxable</Badge>
                    ) : (
                      <Badge variant="secondary">Exempt</Badge>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}

        <CardFooter>
          <span className="font-medium text-foreground">Origin</span> is the column that stops a
          duplicate. Post Office interest and bond coupons post themselves from the portfolio; hand
          entering one that already posted produces two entries that both look legitimate.
        </CardFooter>
      </Card>
    </>
  );
}
