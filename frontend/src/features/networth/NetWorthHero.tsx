import { Card, CardContent } from "@/ui/primitives/Card";
import { Pill } from "@/ui/primitives/Pill";
import { Progress } from "@/ui/primitives/Progress";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { TrendChart } from "./TrendChart";
import type { NetWorth, TrendPoint } from "@/api/queries/networth";
import { formatDate, formatMoney, formatPercent } from "@/money/format";
import { percentOf, subtract } from "@/money/Money";

/**
 * The landing figure: investable net worth, the three chips, the Have/Owe row,
 * target progress, and a twelve-month trend beside it (PRODUCT.md §5.1).
 */
export function NetWorthHero({
  netWorth,
  trend,
  isLoading,
}: {
  netWorth?: NetWorth;
  trend?: TrendPoint[];
  isLoading: boolean;
}) {
  if (isLoading || !netWorth) {
    return (
      <Card elevated>
        <CardContent className="grid lg:grid-cols-[1.1fr_1fr] gap-6">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-12 w-64" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
          <Skeleton className="h-[180px] w-full" />
        </CardContent>
      </Card>
    );
  }

  const progress = percentOf(netWorth.investable, netWorth.target);
  const remaining = subtract(netWorth.target, netWorth.investable);

  return (
    <Card elevated>
      <CardContent className="grid lg:grid-cols-[1.1fr_1fr] gap-6 items-start">
        <div className="flex flex-col gap-3.5 min-w-0">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Investable net worth
            </p>
            <Amount
              value={netWorth.investable}
              className="font-display font-bold text-[clamp(2.1rem,4.6vw,3.1rem)] tracking-[-0.035em] leading-[1.05] block mt-1"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <Pill label="Day change">
              <Delta value={netWorth.dayChange} pct={netWorth.dayChangePct} compact />
            </Pill>
            <Pill label="All time">
              <Delta value={netWorth.allTimeChange} pct={netWorth.allTimeChangePct} compact />
            </Pill>
            <Pill label="Portfolio XIRR">
              {netWorth.xirrPct === null ? (
                <span className="text-muted-foreground">—</span>
              ) : (
                formatPercent(netWorth.xirrPct)
              )}
            </Pill>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-2 border-y border-border-soft py-3">
            <Figure label="Have" value={formatMoney(netWorth.have, { compact: true })} />
            <Figure label="Owe" value={formatMoney(netWorth.owe, { compact: true })} />
            <Figure label="Invested" value={formatMoney(netWorth.invested, { compact: true })} />
            <Figure
              label="Incl. assets"
              value={formatMoney(netWorth.totalIncludingAssets, { compact: true })}
            />
          </dl>

          <p className="text-[11.5px] text-muted-foreground leading-relaxed">
            Physical and protection assets are excluded from the targets below — a depreciating
            car in the rebalancing denominator distorts every other sleeve.
          </p>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Target {formatMoney(netWorth.target, { compact: true })}
              </span>
              <span className="font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {formatPercent(progress)}
              </span>
            </div>
            <Progress value={progress} label="Progress towards the net worth target" />
            <p className="text-[11.5px] text-muted-foreground">
              <Amount value={remaining} compact className="text-ink-2" /> remaining
              {netWorth.projectedTargetDate &&
                ` · on current run rate that lands around ${formatDate(netWorth.projectedTargetDate)}`}
              .
            </p>
          </div>
        </div>

        <TrendChart points={trend ?? []} />
      </CardContent>
    </Card>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </dt>
      <dd data-blurable className="font-mono text-[14px] tabular-nums mt-0.5">
        {value}
      </dd>
    </div>
  );
}
