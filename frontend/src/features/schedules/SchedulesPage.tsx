import { Card, CardHeader } from "@/ui/primitives/Card";
import { StatTiles } from "@/ui/primitives/StatTile";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { EmptyState, ErrorState } from "@/ui/primitives/States";
import { Amount } from "@/ui/money/Amount";
import { NotesCard, PageHeading, SplitRow } from "@/ui/layout/Panels";
import { PaymentCalendar } from "./PaymentCalendar";
import { FREQUENCY_LABEL, useGeneratedSchedules } from "@/api/queries/schedules";
import { formatDate } from "@/money/format";
import { sum, zero } from "@/money/Money";

/**
 * The feature that removes most of the typing: an instrument's principal, rate,
 * payout frequency and tenure generate every future payment (PRODUCT.md §6.3).
 */
export default function SchedulesPage() {
  const query = useGeneratedSchedules();
  const rows = query.data ?? [];

  if (query.error) {
    return <ErrorState error={query.error} what="schedules" onRetry={() => query.refetch()} />;
  }

  const postedThisFy = rows.length ? sum(rows.map((r) => r.postedThisFy)) : zero();
  const remaining = rows.reduce((count, row) => count + row.remainingThisFy, 0);

  return (
    <>
      <PageHeading
        title="Auto-schedules"
        subtitle="Log an instrument once; its whole payment schedule generates itself"
      />

      <StatTiles
        tiles={[
          { label: "Schedules", value: String(rows.length), sub: "Instruments generating income" },
          { label: "Posted this FY", value: <Amount value={postedThisFy} compact /> },
          { label: "Payments left", value: String(remaining), sub: "Before 31 March" },
          {
            label: "Exempt schedules",
            value: String(rows.filter((r) => !r.taxable).length),
            sub: "PPF interest, mainly",
          },
        ]}
      />

      <Card>
        <CardHeader title="Generating instruments" subtitle={`${rows.length} schedules`} />
        {query.isLoading ? (
          <TableSkeleton rows={7} columns={8} />
        ) : rows.length === 0 ? (
          <EmptyState
            headline="No schedules yet"
            detail="Record a deposit or bond with its rate and payout frequency and every future payment appears here as a dated row — twelve a year for a Post Office MIS, two for an SGB, one for a cumulative FD."
            actionLabel="Add an instrument"
          />
        ) : (
          <Table caption="Income schedules generated from instrument terms">
            <THead>
              <tr>
                <TH>Instrument</TH>
                <TH align="right">Basis</TH>
                <TH align="right">Rate</TH>
                <TH>Frequency</TH>
                <TH align="right">Per payment</TH>
                <TH align="right">Posted this FY</TH>
                <TH align="right">Next due</TH>
                <TH align="right">Left</TH>
              </tr>
            </THead>
            <TBody>
              {rows.map((row) => (
                <TR key={row.id}>
                  <TD>
                    <span className="font-medium">{row.instrument}</span>
                    {!row.taxable && (
                      <Badge variant="secondary" className="ml-2">
                        Exempt
                      </Badge>
                    )}
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.basis} compact />
                  </TD>
                  <TD align="right" mono>
                    {row.ratePct}%
                  </TD>
                  <TD>
                    <Badge variant="outline">{FREQUENCY_LABEL[row.frequency]}</Badge>
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.perPayment} />
                  </TD>
                  <TD align="right" mono>
                    <Amount value={row.postedThisFy} />
                  </TD>
                  <TD align="right" mono>
                    {row.nextDue ? formatDate(row.nextDue) : <span className="text-muted-foreground">—</span>}
                  </TD>
                  <TD align="right" mono>
                    {row.remainingThisFy}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <SplitRow>
        <PaymentCalendar />
        <NotesCard
          panel={{
            title: "Three rules",
            notes: [
              {
                heading: "Accrual is not receipt",
                body: "A cumulative deposit accrues interest every year but pays once, on maturity. The tax follows the accrual; the cash follows the schedule. They are different dates.",
              },
              {
                heading: "Rates need an effective-from date",
                body: "A savings rate that changed in September applies to part of the year only. A schedule that holds a single rate quietly misstates both halves.",
              },
              {
                heading: "A generated payment is a prediction",
                body: "These rows are what the terms imply. When the bank credits something different, the bank is right and the schedule gets corrected.",
              },
            ],
          }}
        />
      </SplitRow>
    </>
  );
}
