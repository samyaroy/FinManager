import { cn } from "@/lib/cn";

/**
 * A progress bar with an optional brass tick for a target mark
 * (DESIGN.md §5 — "Progress plus an absolutely positioned brass tick").
 */
export function Progress({
  value,
  targetPct,
  label,
  className,
}: {
  /** 0–100. */
  value: number;
  /** 0–100; draws the brass target tick when set. */
  targetPct?: number;
  label: string;
  className?: string;
}) {
  const clamped = Math.max(0, Math.min(100, value));
  return (
    <div
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-label={label}
      className={cn(
        "relative h-2 w-full rounded-full bg-secondary border border-border-soft",
        className,
      )}
    >
      <div
        className="absolute inset-y-px left-px rounded-full bg-primary"
        style={{ width: `calc(${clamped}% - 2px)` }}
      />
      {targetPct !== undefined && (
        <div
          className="absolute -top-1 -bottom-1 w-0.5 rounded bg-primary"
          style={{ left: `${Math.max(0, Math.min(100, targetPct))}%` }}
        />
      )}
    </div>
  );
}
