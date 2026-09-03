import { Link } from "react-router-dom";
import { Card, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Button } from "@/ui/primitives/Button";
import { EmptyState, ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { PageHeading } from "@/ui/layout/Panels";
import { FreshnessBar } from "@/features/networth/FreshnessBar";
import { TransactionForm } from "./TransactionForm";
import { useTransactions } from "@/api/queries/transactions";
import { getCategory } from "@/domain/categories/registry";
import { formatDate } from "@/money/format";
import { formatQuantity, quantity } from "@/money/Quantity";
import { isNegative } from "@/money/Money";

/** The ledger. Everything else in the app is derived from it (PRODUCT.md §2). */
export default function TransactionsPage() {
  const query = useTransactions();
  const rows = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} what="transactions" onRetry={() => query.refetch()} />;
  }

  return (
    <>
      <FreshnessBar />
      <PageHeading
        title="Transactions"
        subtitle="The only source of truth — holdings and cost basis are derived from these rows"
        action={
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" asChild>
              <Link to="/networth/transactions/import">Import</Link>
            </Button>
            <TransactionForm />
          </div>
        }
      />

      <Card>
        <CardHeader title="Ledger" subtitle={`${rows.length} entries, newest first`} />
        {query.isLoading ? (
          <TableSkeleton rows={8} columns={6} />
        ) : rows.length === 0 ? (
          <EmptyState
            headline="No transactions yet"
            detail="Every holding, cost basis and category total in this app is derived from this ledger, so it starts here. Import a broker contract-note CSV, upload a CAS statement, or add an entry by hand."
            actionLabel="Import transactions"
          />
        ) : (
          <Table caption="Transaction ledger, newest first">
            <THead>
              <tr>
                <TH>Date</TH>
                <TH>Kind</TH>
                <TH>Instrument</TH>
                <TH className="hidden md:table-cell">Broker</TH>
                <TH align="right" className="hidden md:table-cell">Qty</TH>
                <TH align="right">Amount</TH>
                <TH className="hidden lg:table-cell">Note</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((row) => {
                const view = getCategory(row.categoryKey);
                return (
                  <TR key={row.id}>
                    <TD mono>{formatDate(row.date)}</TD>
                    <TD>
                      <Badge variant={isNegative(row.amount) ? "outline" : "gain"}>
                        {row.kind}
                      </Badge>
                    </TD>
                    <TD>
                      <span className="inline-flex items-center gap-2">
                        <i
                          aria-hidden
                          className="size-[7px] rounded-[2px] shrink-0"
                          style={{ background: `var(--${view?.accent ?? "ink-2"})` }}
                        />
                        {row.instrument ?? <span className="text-muted-foreground">—</span>}
                      </span>
                    </TD>
                    <TD className="hidden md:table-cell">{row.broker}</TD>
                    <TD align="right" mono className="hidden md:table-cell">
                      {row.quantity ? (
                        formatQuantity(quantity(row.quantity), 8)
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TD>
                    <TD align="right" mono>
                      <Amount value={row.amount} signed />
                    </TD>
                    <TD className="hidden lg:table-cell text-muted-foreground text-[11.5px]">
                      {row.note}
                    </TD>
                  </TR>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </>
  );
}
