import { Badge } from "@/ui/primitives/Badge";
import { Button } from "@/ui/primitives/Button";
import { Sparkline } from "@/ui/charts/Sparkline";
import { Amount, Empty } from "./Amount";
import { Delta, DeltaPct } from "./Delta";
import { FreshnessMark } from "./FreshnessMark";
import { Weight } from "./Weight";
import type { Cell } from "@/domain/categories/types";
import { formatDate, formatSignedPercent, formatPercent } from "@/money/format";
import { formatQuantity } from "@/money/Quantity";
import { relativeTime } from "@/domain/freshness";
import { cn } from "@/lib/cn";

/**
 * Renders a `Cell` descriptor. The registry describes what a column shows; this
 * is the only place that decides how it looks, which is what keeps `domain/`
 * free of React.
 */
export function CellView({ cell }: { cell: Cell }) {
  switch (cell.kind) {
    case "empty":
      return <Empty />;

    case "text":
      return (
        <span
          className={cn(
            cell.muted && "text-muted-foreground",
            cell.strong && "font-medium text-foreground",
          )}
          title={cell.hint}
        >
          {cell.value}
        </span>
      );

    case "money":
      return (
        <Amount
          value={cell.value}
          compact={cell.compact}
          dp={cell.dp}
          blurable={cell.blurable ?? true}
        />
      );

    case "money-native":
      // INR is the primary figure; the native amount sits muted beside it.
      return (
        <span className="inline-flex items-baseline gap-1.5 justify-end">
          <Amount value={cell.value} />
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            <Amount value={cell.native} blurable={false} />
          </span>
        </span>
      );

    case "delta":
      return <Delta value={cell.value} pct={cell.pct} />;

    case "pct":
      return cell.signed ? (
        <DeltaPct pct={cell.value} />
      ) : (
        <span className="font-mono tabular-nums">
          {cell.signed ? formatSignedPercent(cell.value) : formatPercent(cell.value)}
        </span>
      );

    case "weight":
      return <Weight pct={cell.value} showBar={cell.showBar} />;

    case "date":
      if (!cell.value) return <Empty />;
      return (
        <span className="font-mono tabular-nums whitespace-nowrap">
          {formatDate(cell.value)}
          {cell.relative && (
            <span className="ml-1.5 text-[10.5px] text-muted-foreground">
              {relativeLabel(cell.value)}
            </span>
          )}
        </span>
      );

    case "badge":
      return <Badge variant={cell.tone ?? "outline"}>{cell.label}</Badge>;

    case "isin":
      return <IsinCell value={cell.value} status={cell.status} />;

    case "freshness":
      return (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <FreshnessMark source={cell.source} asOf={cell.asOf} />
          <span className="text-[11px] text-muted-foreground">{relativeTime(cell.asOf)}</span>
        </span>
      );

    case "quantity":
      return (
        <span className="font-mono tabular-nums">{formatQuantity(cell.value, cell.dp)}</span>
      );

    case "sparkline":
      return <Sparkline values={cell.values} accent={cell.accent} label={cell.label} />;

    case "instrument":
      return (
        <span className="inline-flex items-center gap-1.5 min-w-0">
          {cell.source && cell.asOf && <FreshnessMark source={cell.source} asOf={cell.asOf} />}
          <span className="min-w-0">
            {cell.ticker && <span className="font-medium">{cell.ticker}</span>}
            <span className={cn("block truncate text-[11px] text-muted-foreground")}>
              {cell.name}
            </span>
          </span>
        </span>
      );

    case "stack":
      return (
        <span className="block min-w-0">
          <CellView cell={cell.primary} />
          <span className="block truncate text-[11px] text-muted-foreground">
            {cell.secondary}
          </span>
        </span>
      );

    case "cells":
      return (
        <span className="inline-flex items-center gap-1.5 justify-end flex-wrap">
          {cell.items.map((item, i) => (
            <CellView key={i} cell={item} />
          ))}
        </span>
      );
  }
}

/**
 * An unresolved ISIN renders as a `resolve` button, never a blank cell — a blank
 * reads as "none" when it means "not looked up" (PRODUCT.md §8).
 */
function IsinCell({ value, status }: { value: string | null; status: string }) {
  if (status === "unresolved") {
    return (
      <Button variant="outline" size="sm" className="h-5 px-1.5 text-[10.5px] font-mono">
        resolve
      </Button>
    );
  }
  if (status === "not_applicable" || !value) {
    return (
      <span className="text-[10.5px] text-muted-foreground" title="No ISIN exists for this instrument">
        n/a
      </span>
    );
  }
  return (
    <Badge variant="secondary" className="font-mono text-[10.5px] normal-case tracking-normal">
      {value}
    </Badge>
  );
}

/** Days-to or days-since, whichever the date calls for. */
function relativeLabel(iso: string): string {
  const days = Math.round((new Date(iso).getTime() - Date.now()) / 86_400_000);
  if (days === 0) return "today";
  if (days > 0) return `in ${days}d`;
  return `${Math.abs(days)}d ago`;
}
