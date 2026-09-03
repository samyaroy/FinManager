import { Card, CardContent } from "@/ui/primitives/Card";
import { Badge } from "@/ui/primitives/Badge";
import { Amount } from "@/ui/money/Amount";
import { Delta } from "@/ui/money/Delta";
import { DriftChip } from "@/ui/primitives/Chip";
import { Progress } from "@/ui/primitives/Progress";
import { isTargeted } from "@/domain/allocation";
import { formatMoney, formatPercent } from "@/money/format";
import { multiply, subtract, type Money } from "@/money/Money";
import type { AnyCategoryView } from "@/domain/categories/types";

/**
 * Swatch, title, subtitle, current value, gain chip, and — only where the
 * category has a target — a weight-vs-target bar with the drift in pp and
 * rupees (PRODUCT.md §7).
 */
export function CategoryHeader({
  view,
  total,
  invested,
  investableTotal,
}: {
  view: AnyCategoryView;
  total: Money;
  invested: Money | null;
  investableTotal: Money | null;
}) {
  const gain = invested ? subtract(total, invested) : null;
  const gainPct =
    invested && Number(invested.minor) !== 0
      ? (Number(subtract(total, invested).minor) / Number(invested.minor)) * 100
      : undefined;

  const targeted = isTargeted(view.allocation);
  const actualPct =
    targeted && investableTotal && Number(investableTotal.minor) !== 0
      ? (Number(total.minor) / Number(investableTotal.minor)) * 100
      : null;

  return (
    <Card elevated>
      <CardContent className="flex flex-wrap items-start gap-x-8 gap-y-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <i
              aria-hidden
              className="size-2.5 rounded-[3px] shrink-0"
              style={{ background: `var(--${view.accent})` }}
            />
            <h1 className="font-display font-bold text-2xl tracking-tight">{view.title}</h1>
          </div>
          <p className="text-[12px] text-muted-foreground mt-1 max-w-[46ch]">{view.subtitle}</p>
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Current value
          </span>
          <Amount
            value={total}
            className="font-display font-bold text-[clamp(1.8rem,3.4vw,2.4rem)] tracking-[-0.035em]"
          />
          {gain && <Delta value={gain} pct={gainPct} className="text-[12.5px]" />}
        </div>

        {targeted && actualPct !== null && investableTotal ? (
          <div className="flex flex-col gap-1.5 min-w-[240px] flex-1">
            <div className="flex items-center gap-2">
              <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                Weight vs target
              </span>
              <DriftChip pp={actualPct - view.allocation.targetPct} />
            </div>
            <Progress
              value={(actualPct / 50) * 100}
              targetPct={(view.allocation.targetPct / 50) * 100}
              label={`${view.title} weight against target`}
            />
            <p className="text-[11.5px] text-muted-foreground">
              {formatPercent(actualPct)} of investable net worth against a{" "}
              {view.allocation.targetPct}% target —{" "}
              {formatMoney(
                subtract(total, multiply(investableTotal, view.allocation.targetPct / 100)),
                { signed: true },
              )}{" "}
              from the intended weight.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5 max-w-[34ch]">
            <Badge variant="outline" className="self-start">
              No target
            </Badge>
            <p className="text-[11.5px] text-muted-foreground leading-relaxed">
              {!targeted
                ? view.allocation.reason
                : "This category has no allocation target."}
              . It is excluded from the drift maths so it cannot distort the other sleeves.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
