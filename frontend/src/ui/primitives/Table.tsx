import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";
import { ScrollArea } from "./ScrollArea";

/**
 * The table shell. Numbers are mono and tabular; the first column is sans.
 * A screen-reader caption is required (DESIGN.md §10) — the prop is not optional.
 */
export function Table({
  caption,
  className,
  children,
  ...props
}: ComponentProps<"table"> & { caption: string }) {
  // Every wide table lives inside a ScrollArea so the page body never scrolls
  // sideways (DESIGN.md §5, §7).
  return (
    <ScrollArea className="w-full">
      <table className={cn("w-full border-collapse text-left", className)} {...props}>
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </ScrollArea>
  );
}

export function THead({ className, ...props }: ComponentProps<"thead">) {
  return <thead className={cn("bg-secondary", className)} {...props} />;
}

export function TBody({ className, ...props }: ComponentProps<"tbody">) {
  return <tbody className={cn("divide-y divide-border-soft", className)} {...props} />;
}

export function TR({ className, ...props }: ComponentProps<"tr">) {
  return <tr className={cn("hover:bg-secondary/45 transition-colors", className)} {...props} />;
}

export function TH({
  className,
  align = "left",
  ...props
}: ComponentProps<"th"> & { align?: "left" | "right" }) {
  return (
    <th
      scope="col"
      className={cn(
        "px-3 py-2 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground whitespace-nowrap border-b border-border",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
      {...props}
    />
  );
}

export function TD({
  className,
  align = "left",
  mono = false,
  ...props
}: ComponentProps<"td"> & { align?: "left" | "right"; mono?: boolean }) {
  return (
    <td
      className={cn(
        "px-3 py-2 align-middle",
        mono ? "font-mono text-[12.5px] tabular-nums" : "text-[12.5px]",
        align === "right" ? "text-right" : "text-left",
        className,
      )}
      {...props}
    />
  );
}

/** A group header inside a table, naming the source and its latency. */
export function TGroupRow({
  colSpan,
  label,
  meta,
}: {
  colSpan: number;
  label: string;
  meta?: React.ReactNode;
}) {
  return (
    <tr className="bg-secondary/70">
      <th
        scope="colgroup"
        colSpan={colSpan}
        className="px-3 py-1.5 text-left text-[10.5px] font-semibold uppercase tracking-[0.1em] text-ink-2 border-y border-border-soft"
      >
        <span className="flex items-center gap-2">
          {label}
          {meta && <span className="font-normal normal-case tracking-normal text-muted-foreground">{meta}</span>}
        </span>
      </th>
    </tr>
  );
}
