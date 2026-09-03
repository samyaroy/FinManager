import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { driftBand } from "@/domain/allocation";
import { formatPP } from "@/money/format";

/** A small inline marker. Status colour is passed in, never hard-coded. */
export function Chip({
  children,
  className,
  tone = "neutral",
}: {
  children: ReactNode;
  className?: string;
  tone?: "neutral" | "quiet" | "brass";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1.5 py-px font-mono text-[11px] tabular-nums whitespace-nowrap",
        tone === "brass" && "border-primary/45 text-primary",
        tone === "neutral" && "border-border text-ink-2",
        tone === "quiet" && "border-transparent text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * Drift magnitude, not direction. Over-target is not "good" and under-target is
 * not "bad", so this never uses gain/loss colours (DESIGN.md §6, §11).
 */
export function DriftChip({ pp }: { pp: number }) {
  const band = driftBand(pp);
  return (
    <Chip tone={band === "notable" ? "brass" : band === "slight" ? "neutral" : "quiet"}>
      {formatPP(pp)}
    </Chip>
  );
}
