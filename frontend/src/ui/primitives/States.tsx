import { AlertTriangle, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "./Button";
import { Card, CardContent } from "./Card";
import { ApiError } from "@/api/client";
import { relativeTime } from "@/domain/freshness";

/**
 * An error says what failed, when it last succeeded, and offers a retry — never
 * a bare spinner (DESIGN.md §10). Other sources keep working.
 */
export function ErrorState({
  error,
  onRetry,
  what = "this data",
}: {
  error: unknown;
  onRetry?: () => void;
  what?: string;
}) {
  const apiError = error instanceof ApiError ? error : null;
  const source = apiError?.provider ?? what;

  return (
    <Card className="border-loss/35">
      <CardContent className="flex items-start gap-3">
        <AlertTriangle className="size-4 text-loss shrink-0 mt-0.5" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium">Could not load {source}</p>
          <p className="text-[11.5px] text-muted-foreground mt-0.5">
            {error instanceof Error ? error.message : "An unexpected error occurred."}
            {apiError?.lastSuccess &&
              ` Last succeeded ${relativeTime(apiError.lastSuccess)}.`}
          </p>
        </div>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw />
            Retry
          </Button>
        )}
      </CardContent>
    </Card>
  );
}

/**
 * An empty state explains what would go here and offers the action that fills
 * it (PRODUCT.md §8) — never a blank table.
 */
export function EmptyState({
  headline,
  detail,
  actionLabel,
  onAction,
  icon,
}: {
  headline: string;
  detail: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-start gap-2 px-4 py-8 max-w-[52ch]">
      {icon}
      <p className="text-[13px] font-medium">{headline}</p>
      <p className="text-[12px] text-muted-foreground leading-relaxed">{detail}</p>
      {actionLabel && (
        <Button variant="outline" size="sm" className="mt-1" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

/**
 * A provider being down does not take the page with it: this names the source
 * and its last success and lets everything else keep rendering.
 */
export function ProviderBanner({
  provider,
  lastSuccess,
  onRetry,
}: {
  provider: string;
  lastSuccess: string;
  onRetry?: () => void;
}) {
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-primary/40 bg-accent px-3 py-2 text-[12px] text-accent-foreground">
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
      <span>
        <span className="font-medium">{provider}</span> prices last updated{" "}
        {relativeTime(lastSuccess)}. Other sources are unaffected.
      </span>
      {onRetry && (
        <Button variant="outline" size="sm" className="ml-auto h-6" onClick={onRetry}>
          Retry
        </Button>
      )}
    </div>
  );
}
