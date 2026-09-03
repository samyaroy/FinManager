import { cn } from "@/lib/cn";
import { abs, isNegative, isZero, type Money } from "@/money/Money";
import { formatINR } from "@/money/format";

/**
 * Sign, arrow **and** colour — never colour alone, so it survives
 * colour-blindness, greyscale and a bad projector (DESIGN.md §1, §11).
 */
export function Delta({
  value,
  pct,
  compact = false,
  className,
  blurable = true,
}: {
  value: Money;
  pct?: number;
  compact?: boolean;
  className?: string;
  blurable?: boolean;
}) {
  const flat = isZero(value);
  const positive = !isNegative(value);

  return (
    <span
      data-blurable={blurable || undefined}
      className={cn(
        "font-mono tabular-nums inline-flex items-center gap-1 whitespace-nowrap",
        flat ? "text-muted-foreground" : positive ? "text-gain" : "text-loss",
        className,
      )}
    >
      <span aria-hidden>{flat ? "–" : positive ? "▲" : "▼"}</span>
      {flat ? "" : positive ? "+" : "−"}
      {formatINR(abs(value), { compact })}
      {pct !== undefined && Number.isFinite(pct) && (
        <span className="opacity-65">
          {flat ? "" : positive ? "+" : "−"}
          {Math.abs(pct).toFixed(1)}%
        </span>
      )}
      <span className="sr-only">{flat ? "unchanged" : positive ? "up" : "down"}</span>
    </span>
  );
}

/** The same rules for a bare percentage with no rupee figure beside it. */
export function DeltaPct({ pct, className }: { pct: number; className?: string }) {
  if (!Number.isFinite(pct)) return <span className="text-muted-foreground">—</span>;
  const flat = pct === 0;
  const positive = pct > 0;
  return (
    <span
      className={cn(
        "font-mono tabular-nums inline-flex items-center gap-1",
        flat ? "text-muted-foreground" : positive ? "text-gain" : "text-loss",
        className,
      )}
    >
      <span aria-hidden>{flat ? "–" : positive ? "▲" : "▼"}</span>
      {flat ? "" : positive ? "+" : "−"}
      {Math.abs(pct).toFixed(1)}%
      <span className="sr-only">{flat ? "unchanged" : positive ? "up" : "down"}</span>
    </span>
  );
}
