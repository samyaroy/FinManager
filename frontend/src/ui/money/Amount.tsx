import { cn } from "@/lib/cn";
import { formatINR, type FormatOptions } from "@/money/format";
import type { Money } from "@/money/Money";

/**
 * Takes `Money`, never `number`. This is the component that stops float
 * arithmetic reaching the screen (DESIGN.md §6).
 */
export function Amount({
  value,
  compact = false,
  dp,
  bare,
  signed,
  className,
  blurable = true,
}: {
  value: Money;
  className?: string;
  /** Sensitive figures blur with the privacy toggle; layout is unchanged. */
  blurable?: boolean;
} & FormatOptions) {
  return (
    <span
      data-blurable={blurable || undefined}
      className={cn("font-mono tabular-nums tracking-[-0.02em]", className)}
    >
      {formatINR(value, { compact, dp, bare, signed })}
    </span>
  );
}

/** `—` for "no value recorded". Never used where the value is genuinely zero. */
export function Empty({ className }: { className?: string }) {
  return (
    <span className={cn("text-muted-foreground", className)} aria-label="no value recorded">
      —
    </span>
  );
}

/** Renders the amount, or the empty mark when there is nothing recorded. */
export function AmountOrEmpty({
  value,
  ...props
}: { value: Money | null | undefined } & Omit<
  React.ComponentProps<typeof Amount>,
  "value"
>) {
  return value ? <Amount value={value} {...props} /> : <Empty />;
}
