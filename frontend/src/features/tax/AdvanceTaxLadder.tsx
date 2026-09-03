import { Card, CardFooter, CardHeader } from "@/ui/primitives/Card";
import { Badge } from "@/ui/primitives/Badge";
import { Progress } from "@/ui/primitives/Progress";
import { TableSkeleton } from "@/ui/primitives/Skeleton";
import { Amount } from "@/ui/money/Amount";
import { useAdvanceTax } from "@/api/queries/tax";
import { useFY } from "@/app/FYProvider";
import { ADVANCE_TAX_THRESHOLD } from "@/domain/financialYear";
import { formatDate, formatMoney } from "@/money/format";
import { money, percentOf, subtract } from "@/money/Money";

const TONE = {
  paid: "gain",
  due: "brass",
  upcoming: "secondary",
  missed: "loss",
} as const;

/** 15 Jun / Sep / Dec / Mar at cumulative 15/45/75/100% (PRODUCT.md §6.4). */
export function AdvanceTaxLadder() {
  const { fy } = useFY();
  const query = useAdvanceTax(fy.label);

  return (
    <Card>
      <CardHeader title="Advance tax ladder" subtitle={`${fy.label} instalments`} />
      {query.isLoading ? (
        <TableSkeleton rows={4} columns={3} />
      ) : (
        <ul className="divide-y divide-border-soft">
          {query.data?.map((rung) => {
            const paidPct = percentOf(rung.paid, rung.due);
            const shortfall = subtract(rung.due, rung.paid);
            return (
              <li key={rung.label} className="px-4 py-3 flex flex-col gap-1.5">
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-[12.5px] font-medium">{rung.label}</span>
                  <Badge variant={TONE[rung.status]}>{rung.status}</Badge>
                  <span className="text-[11px] text-muted-foreground">
                    cumulative {rung.cumulativePct}% · due {formatDate(rung.date)}
                  </span>
                  <span className="ml-auto font-mono text-[11.5px] tabular-nums">
                    <Amount value={rung.paid} compact /> / <Amount value={rung.due} compact />
                  </span>
                </div>
                <Progress value={Math.min(paidPct, 100)} label={`${rung.label} instalment paid`} />
                {Number(shortfall.minor) > 0 && rung.status !== "upcoming" && (
                  <p className="text-[11.5px] text-muted-foreground">
                    {formatMoney(shortfall)} short. Interest under sections 234B and 234C runs at 1%
                    a month on the shortfall.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <CardFooter>
        Advance tax applies only where the year's liability exceeds{" "}
        {formatMoney(money(String(ADVANCE_TAX_THRESHOLD)))} after TDS. These are estimates — check
        them with a CA.
      </CardFooter>
    </Card>
  );
}
