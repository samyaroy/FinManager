import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { TBody, TD, TH, THead, TR, Table } from "@/ui/primitives/Table";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { getCategory } from "@/domain/categories/registry";
import { formatDate, formatMoney } from "@/money/format";
import { sum, zero } from "@/money/Money";
import { useNow } from "@/lib/useNow";
import type { CalendarEvent } from "@/api/queries/calendar";

/** Money out: renewals, PUC, servicing and advance tax on the same clock. */
export function ObligationList({
  events,
  isLoading,
}: {
  events: readonly CalendarEvent[];
  isLoading: boolean;
}) {
  const now = useNow();
  const total = events.length ? sum(events.map((e) => e.amount)) : zero();

  return (
    <Card>
      <CardHeader title="Money out" subtitle="Renewals, servicing, statutory dates and tax" />
      {isLoading ? (
        <TableSkeleton rows={8} columns={4} />
      ) : (
        <Table caption="Obligations falling due over the next twelve months">
          <THead>
            <tr>
              <TH>Obligation</TH>
              <TH align="right">Due</TH>
              <TH>In</TH>
              <TH align="right">Amount</TH>
            </tr>
          </THead>
          <TBody>
            {events.map((event) => {
              const days = Math.round((new Date(event.date).getTime() - now) / 86_400_000);
              const view = getCategory(event.categoryKey);
              return (
                <TR key={event.id}>
                  <TD>
                    <span className="inline-flex items-start gap-2">
                      <i
                        aria-hidden
                        className="size-[7px] rounded-[2px] shrink-0 mt-1.5"
                        style={{ background: `var(--${view?.accent ?? "cat-liability"})` }}
                      />
                      <span className="min-w-0">
                        <span className="font-medium">{event.title}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {event.subtitle}
                        </span>
                      </span>
                    </span>
                  </TD>
                  <TD align="right" mono>
                    {formatDate(event.date)}
                  </TD>
                  <TD>
                    <Badge variant={days <= 30 ? "brass" : "secondary"}>
                      {days < 0 ? "overdue" : `${days}d`}
                    </Badge>
                  </TD>
                  <TD align="right" mono>
                    <Amount value={event.amount} />
                  </TD>
                </TR>
              );
            })}
          </TBody>
        </Table>
      )}
      <CardFooter>
        {formatMoney(total)} due over the next twelve months. Advance tax figures are estimates —
        check them with a CA.
      </CardFooter>
    </Card>
  );
}
