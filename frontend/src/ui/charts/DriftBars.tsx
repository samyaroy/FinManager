import { cn } from "@/lib/cn";
import { DriftChip } from "@/ui/primitives/Chip";
import { SCALE_MAX, type AllocationRow } from "@/domain/allocation";
import { formatPercent } from "@/money/format";

/**
 * The chart that replaced two donuts. One row per category: a filled bar for
 * actual weight, a brass tick for target, a signed drift chip.
 *
 * The axis ceiling is fixed rather than data-driven, so bars stay comparable
 * between renders and between categories (DESIGN.md §6).
 */
export function DriftBars({
  rows,
  showTarget = true,
  className,
}: {
  rows: readonly AllocationRow[];
  /** Off for category spreads, which reuse this chart without a target tick. */
  showTarget?: boolean;
  className?: string;
}) {
  const ceiling = showTarget
    ? SCALE_MAX
    : Math.max(SCALE_MAX / 2, ...rows.map((r) => r.actualPct)) * 1.05;

  return (
    <div
      className={cn("divide-y divide-border-soft", className)}
      role="img"
      aria-label={describe(rows, showTarget)}
    >
      {rows.map((row) => (
        <div
          key={row.key}
          className="grid grid-cols-[minmax(88px,112px)_1fr_88px] items-center gap-3 py-1.5"
        >
          <div className="flex items-center gap-2 min-w-0">
            <i
              className="size-[7px] rounded-[2px] shrink-0"
              style={{ background: `var(--cat-${row.key}, var(--ink-2))` }}
            />
            <span className="truncate text-xs text-ink-2" title={row.label}>
              {row.label}
            </span>
          </div>

          <div className="relative h-[19px] rounded bg-secondary border border-border-soft">
            <div
              className="absolute inset-y-px left-px rounded-[3px] opacity-90"
              style={{
                width: `calc(${Math.min((row.actualPct / ceiling) * 100, 100)}% - 2px)`,
                background: `var(--cat-${row.key}, var(--ink-2))`,
              }}
            />
            {showTarget && (
              <div
                className="absolute -top-[3px] -bottom-[3px] w-0.5 rounded bg-primary"
                style={{ left: `${Math.min((row.targetPct / ceiling) * 100, 100)}%` }}
                aria-hidden
              />
            )}
          </div>

          <div className="flex items-center justify-end gap-2 font-mono text-[11.5px] tabular-nums">
            <span>{formatPercent(row.actualPct)}</span>
            {showTarget && <DriftChip pp={row.actualPct - row.targetPct} />}
          </div>
        </div>
      ))}
    </div>
  );
}

function describe(rows: readonly AllocationRow[], showTarget: boolean): string {
  if (rows.length === 0) return "No allocation data";
  const parts = rows
    .slice(0, 4)
    .map((r) =>
      showTarget
        ? `${r.label} ${r.actualPct.toFixed(1)}% against a ${r.targetPct}% target`
        : `${r.label} ${r.actualPct.toFixed(1)}%`,
    );
  return `${showTarget ? "Allocation drift" : "Spread"}: ${parts.join("; ")}.`;
}
