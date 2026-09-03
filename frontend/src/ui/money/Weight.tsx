import { cn } from "@/lib/cn";
import { formatPercent } from "@/money/format";

/** A share of the whole — a portfolio weight, a broker's share, a utilisation. */
export function Weight({
  pct,
  className,
  showBar = false,
}: {
  pct: number;
  className?: string;
  showBar?: boolean;
}) {
  if (!Number.isFinite(pct)) return <span className="text-muted-foreground">—</span>;
  return (
    <span className={cn("inline-flex items-center gap-2 justify-end", className)}>
      {showBar && (
        <span
          aria-hidden
          className="h-1 w-10 rounded-full bg-secondary border border-border-soft overflow-hidden shrink-0"
        >
          <span
            className="block h-full bg-ink-2/45"
            style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
          />
        </span>
      )}
      <span className="font-mono text-[12.5px] tabular-nums">{formatPercent(pct)}</span>
    </span>
  );
}
