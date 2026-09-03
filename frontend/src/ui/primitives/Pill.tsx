import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * A labelled figure on the hero card — day change, all-time change, XIRR.
 * Larger and quieter than a Badge, which carries state rather than a number.
 */
export function Pill({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-0.5 rounded-md border border-border-soft bg-secondary/60 px-2.5 py-1.5",
        className,
      )}
    >
      <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {label}
      </span>
      <span className="font-mono text-[13px] tabular-nums leading-none">{children}</span>
    </div>
  );
}
