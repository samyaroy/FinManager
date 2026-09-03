import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { useScheduledPayments } from "@/api/queries/schedules";
import { useFY } from "@/app/FYProvider";
import { formatDate, formatMoney } from "@/money/format";
import { sum, zero } from "@/money/Money";

/** Every scheduled credit to 31 March, taxable and exempt distinguished. */
export function PaymentCalendar() {
  const query = useScheduledPayments();
  const { fy } = useFY();

  const payments = (query.data ?? []).filter((p) => p.date <= fy.end);
  const taxable = payments.filter((p) => p.taxable);
  const exempt = payments.filter((p) => !p.taxable);

  return (
    <Card>
      <CardHeader
        title="Payment calendar"
        subtitle={`Every scheduled credit to ${formatDate(fy.end)}`}
      />
      {query.isLoading ? (
        <TableSkeleton rows={8} columns={4} />
      ) : payments.length === 0 ? (
        <p className="px-4 py-6 text-[12px] text-muted-foreground">
          No further payments are scheduled before the year ends.
        </p>
      ) : (
        <Table caption="Scheduled income payments to the end of the financial year">
          <THead>
            <tr>
              <TH>Date</TH>
              <TH>Instrument</TH>
              <TH>Treatment</TH>
              <TH align="right">Amount</TH>
            </tr>
          </THead>
          <TBody>
            {payments.map((payment) => (
              <TR key={payment.id}>
                <TD mono>{formatDate(payment.date)}</TD>
                <TD>{payment.instrument}</TD>
                <TD>
                  <Badge variant={payment.taxable ? "outline" : "secondary"}>
                    {payment.taxable ? "Taxable" : "Exempt"}
                  </Badge>
                </TD>
                <TD align="right" mono>
                  <Amount value={payment.amount} />
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <CardFooter>
        {formatMoney(taxable.length ? sum(taxable.map((p) => p.amount)) : zero())} taxable and{" "}
        {formatMoney(exempt.length ? sum(exempt.map((p) => p.amount)) : zero())} exempt still to
        come. A generated payment is a prediction — the bank's actual credit wins.
      </CardFooter>
    </Card>
  );
}
