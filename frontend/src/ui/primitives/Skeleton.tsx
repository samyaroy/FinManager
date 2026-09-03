import { cn } from "@/lib/cn";

/**
 * Loading placeholders are sized to the final content so nothing reflows when
 * data lands — no spinner over a whole page (PRODUCT.md §8).
 */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded bg-secondary", className)} />;
}

/** A table skeleton at true row height. */
export function TableSkeleton({ rows = 6, columns = 5 }: { rows?: number; columns?: number }) {
  return (
    <div className="divide-y divide-border-soft" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-3 px-3 h-[33px]">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className={cn("h-3", c === 0 ? "w-[22%]" : "flex-1")} />
          ))}
        </div>
      ))}
    </div>
  );
}
