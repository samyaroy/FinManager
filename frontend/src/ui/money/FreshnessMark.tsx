import { cn } from "@/lib/cn";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/ui/primitives/Tooltip";
import {
  SOURCE_LABEL,
  SOURCE_NOTE,
  isStale,
  relativeTime,
  type SourceKind,
} from "@/domain/freshness";

/**
 * Four sources, four marks. This is the component that keeps promise #2:
 * live, delayed, derived and hand-typed must never look alike (DESIGN.md §1).
 * A square mark means somebody typed it.
 */
const MARK: Record<SourceKind, string> = {
  LIVE: "size-1.5 rounded-full bg-gain animate-pulse-soft",
  DELAYED: "size-1.5 rounded-full bg-primary",
  EOD: "size-1.5 rounded-full bg-primary opacity-70",
  DERIVED: "size-1.5 rounded-full bg-muted-foreground",
  MANUAL: "size-1.5 rounded-[1px] bg-muted-foreground",
};

export function FreshnessMark({
  source,
  asOf,
  className,
}: {
  source: SourceKind;
  asOf: string;
  className?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <i
          className={cn("inline-block shrink-0", MARK[source], className)}
          aria-label={`${SOURCE_LABEL[source]}, ${relativeTime(asOf)}`}
        />
      </TooltipTrigger>
      <TooltipContent>
        <span className="font-semibold">{SOURCE_LABEL[source]}</span> · {relativeTime(asOf)}
        <span className="block mt-1 text-muted-foreground">{SOURCE_NOTE[source]}</span>
      </TooltipContent>
    </Tooltip>
  );
}

/**
 * The mark plus an explicit age, for values old enough that the mark alone
 * would understate it. A stale number that looks live is worse than a missing
 * one (PRODUCT.md §8).
 */
export function FreshnessNote({ source, asOf }: { source: SourceKind; asOf: string }) {
  const stale = isStale({ source, asOf });
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <FreshnessMark source={source} asOf={asOf} />
      {(stale || source === "MANUAL") && (
        <span className={cn("text-[11px]", stale ? "text-primary" : "text-muted-foreground")}>
          {relativeTime(asOf)}
        </span>
      )}
    </span>
  );
}
