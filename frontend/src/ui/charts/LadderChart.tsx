import { cn } from "@/lib/cn";
import { useNow } from "@/lib/useNow";
import { labelPlacement, linearScale } from "./scale";
import { Amount } from "@/ui/money/Amount";
import { formatDate } from "@/money/format";
import type { Money } from "@/money/Money";

/**
 * The maturity ladder. Bar length is time to maturity; the label is the
 * instrument; the right column is the amount landing and its terms.
 *
 * Axis ticks sit at their true positions on the time scale — `space-between` on
 * a non-linear axis is wrong (DESIGN.md §9).
 */
export type LadderRow = {
  id: string;
  title: string;
  subtitle: string;
  date: string;
  amount: Money;
  terms: string;
  accent: string;
};

export function LadderChart({
  rows,
  horizonDays = 365,
  className,
}: {
  rows: readonly LadderRow[];
  horizonDays?: number;
  className?: string;
}) {
  const now = useNow();
  const horizon = now + horizonDays * 86_400_000;
  const scale = linearScale([now, horizon], 100);

  // Ticks at real month boundaries, positioned by the same scale as the bars.
  const axis: { label: string; left: number }[] = [];
  const cursor = new Date();
  cursor.setDate(1);
  for (let i = 0; i <= 12; i += 2) {
    const d = new Date(cursor.getFullYear(), cursor.getMonth() + i, 1);
    const left = scale.t(d.getTime()) * 100;
    if (left <= 100) {
      axis.push({
        label: d.toLocaleDateString("en-IN", { month: "short", year: "2-digit" }),
        left,
      });
    }
  }

  return (
    <div className={cn("flex flex-col", className)}>
      <div className="relative h-4 mb-1 border-b border-border-soft" aria-hidden>
        {axis.map((tick) => (
          <span
            key={tick.label}
            className="absolute -translate-x-1/2 text-[10px] text-muted-foreground"
            style={{ left: `${tick.left}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>

      <ul className="divide-y divide-border-soft">
        {rows.map((row) => {
          const t = scale.t(new Date(row.date).getTime());
          const overdue = new Date(row.date).getTime() < now;
          const width = Math.max(overdue ? 3 : 4, t * 100);
          const placement = labelPlacement(t);

          return (
            <li key={row.id} className="grid grid-cols-[1fr_auto] items-center gap-4 py-2">
              <div className="min-w-0">
                <div className="flex items-baseline gap-2 min-w-0">
                  <span className="truncate text-[12.5px] font-medium">{row.title}</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {row.subtitle}
                  </span>
                </div>

                <div className="relative mt-1 h-[15px] rounded bg-secondary border border-border-soft">
                  <div
                    className="absolute inset-y-px left-px rounded-[3px] opacity-85"
                    style={{
                      width: `calc(${Math.min(width, 100)}% - 2px)`,
                      background: `var(--${row.accent}, var(--ink-2))`,
                    }}
                  />
                  <span
                    className={cn(
                      "absolute top-1/2 -translate-y-1/2 text-[10px] font-mono tabular-nums whitespace-nowrap",
                      placement === "inside"
                        ? "text-background mix-blend-normal"
                        : "text-muted-foreground",
                    )}
                    style={
                      placement === "inside"
                        ? { right: `calc(100% - ${Math.min(width, 100)}% + 6px)` }
                        : { left: `calc(${Math.min(width, 100)}% + 6px)` }
                    }
                  >
                    {overdue ? "matured" : formatDate(row.date)}
                  </span>
                </div>
              </div>

              <div className="text-right shrink-0">
                <Amount value={row.amount} className="text-[12.5px]" />
                <div className="text-[10.5px] text-muted-foreground max-w-[190px] truncate">
                  {row.terms}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
