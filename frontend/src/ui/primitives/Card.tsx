import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

/**
 * Border, fill, radius and shadow each say "separate object" — DESIGN.md §7
 * asks that they be spent by role rather than stamped on every block. The hero
 * takes `elevated`; everything else is a plain bordered card.
 */
export function Card({
  className,
  elevated = false,
  ...props
}: ComponentProps<"section"> & { elevated?: boolean }) {
  return (
    <section
      className={cn(
        "bg-card text-card-foreground rounded-lg border border-border",
        elevated && "shadow-sm",
        className,
      )}
      {...props}
    />
  );
}

/** Title and subtitle sit inline, not stacked — cards here are dense. */
export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <header
      className={cn(
        "flex flex-wrap items-baseline gap-x-2.5 gap-y-1 px-4 py-3 border-b border-border-soft",
        className,
      )}
    >
      <h2 className="font-sans font-semibold text-sm">{title}</h2>
      {subtitle && <p className="text-[11.5px] text-muted-foreground">{subtitle}</p>}
      {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
    </header>
  );
}

export function CardContent({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("p-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "px-4 py-2.5 border-t border-border-soft text-[11.5px] text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}
