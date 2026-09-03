import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export type Tile = { label: string; value: ReactNode; sub?: ReactNode };

/**
 * Four or five tiles joined by 1px gaps over a border-coloured background, so
 * they read as one object rather than five separate cards (DESIGN.md §6).
 */
export function StatTiles({ tiles, className }: { tiles: readonly Tile[]; className?: string }) {
  return (
    <div
      className={cn(
        "grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-px bg-border-soft border border-border rounded-lg overflow-hidden",
        className,
      )}
    >
      {tiles.map((tile) => (
        <div key={tile.label} className="bg-card px-4 py-3.5">
          <div className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            {tile.label}
          </div>
          <div className="font-mono text-[19px] tabular-nums mt-1 tracking-[-0.02em]">
            {tile.value}
          </div>
          {tile.sub && <div className="text-[11px] text-muted-foreground mt-0.5">{tile.sub}</div>}
        </div>
      ))}
    </div>
  );
}
