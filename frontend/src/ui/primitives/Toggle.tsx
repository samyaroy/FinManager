import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/**
 * The Net worth / Income mode switch: brass fill on the selected item inside a
 * 1px brass-bordered container (DESIGN.md §5).
 */
export function ToggleGroup({
  className,
  ...props
}: ComponentProps<typeof ToggleGroupPrimitive.Root>) {
  return (
    <ToggleGroupPrimitive.Root
      className={cn(
        "inline-flex items-center gap-px rounded-lg border border-primary/40 bg-card p-[3px]",
        className,
      )}
      {...props}
    />
  );
}

export function ToggleGroupItem({
  className,
  ...props
}: ComponentProps<typeof ToggleGroupPrimitive.Item>) {
  return (
    <ToggleGroupPrimitive.Item
      className={cn(
        "rounded-md px-2.5 h-[26px] text-[12.5px] font-medium transition-colors whitespace-nowrap",
        "hover:bg-secondary",
        "data-[state=on]:bg-primary data-[state=on]:text-primary-foreground data-[state=on]:hover:bg-primary",
        "focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1",
        className,
      )}
      {...props}
    />
  );
}
