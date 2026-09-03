import { cn } from "@/lib/cn";
import { linearScale, niceCeiling } from "./scale";
import { formatMoney } from "@/money/format";
import { money, toNumber, type Money } from "@/money/Money";

/**
 * A plain vertical bar series — income by kind, income month by month.
 * Uses the same scale helper as every other chart so tick placement is shared.
 */
export type Bar = { key: string; label: string; value: Money; accent?: string };

export function BarSeries({
  bars,
  height = 150,
  className,
  emptyLabel = "Nothing logged yet",
}: {
  bars: readonly Bar[];
  height?: number;
  className?: string;
  emptyLabel?: string;
}) {
  const values = bars.map((b) => toNumber(b.value));
  const max = Math.max(0, ...values);

  if (max === 0) {
    return (
      <p className={cn("text-[12px] text-muted-foreground py-6 text-center", className)}>
        {emptyLabel}
      </p>
    );
  }

  const ceiling = niceCeiling(max * 1.05);
  const y = linearScale([0, ceiling], height);

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <div
        className="flex items-end gap-1.5"
        style={{ height }}
        role="img"
        aria-label={bars
          .map((b) => `${b.label} ${formatMoney(b.value, { compact: true })}`)
          .join(", ")}
      >
        {bars.map((bar) => {
          const value = toNumber(bar.value);
          return (
            <div key={bar.key} className="flex-1 flex flex-col justify-end items-center min-w-0">
              <span className="text-[9.5px] font-mono tabular-nums text-muted-foreground mb-0.5">
                {value > 0 ? formatMoney(bar.value, { compact: true }) : ""}
              </span>
              <div
                className="w-full rounded-t-[3px] min-h-px"
                style={{
                  height: Math.max(value > 0 ? 2 : 0, y.px(value)),
                  background: `var(--${bar.accent ?? "cat-savings"})`,
                  opacity: 0.82,
                }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex gap-1.5">
        {bars.map((bar) => (
          <span
            key={bar.key}
            className="flex-1 text-center text-[10px] text-muted-foreground truncate"
            title={bar.label}
          >
            {bar.label}
          </span>
        ))}
      </div>
      <p className="text-[10.5px] text-muted-foreground text-right">
        Axis ceiling {formatMoney(money(ceiling.toFixed(2)), { compact: true })}
      </p>
    </div>
  );
}
