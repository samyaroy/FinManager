import { useFxRates, useProviderHealth } from "@/api/queries/networth";
import { FreshnessMark } from "@/ui/money/FreshnessMark";
import { Skeleton } from "@/ui/primitives/Skeleton";
import { ProviderBanner } from "@/ui/primitives/States";
import { SOURCE_LABEL, relativeTime } from "@/domain/freshness";
import { describeRates } from "@/money/fx";

/**
 * One line under the header on every data screen: which source last updated
 * when, plus the FX rates in use (PRODUCT.md §4). Reads like
 * "Crypto · live, 14s ago · NSE & NASDAQ · 15-min delayed, 15:24 IST · …".
 */
export function FreshnessBar() {
  const health = useProviderHealth();
  const fx = useFxRates();

  if (health.isLoading) {
    return <Skeleton className="h-4 w-full max-w-[680px]" />;
  }
  if (!health.data) return null;

  const down = health.data.filter((status) => status.failedSince);

  return (
    <div className="flex flex-col gap-2">
      {down.map((status) => (
        <ProviderBanner
          key={status.provider}
          provider={status.label}
          lastSuccess={status.asOf}
          onRetry={() => health.refetch()}
        />
      ))}

      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {health.data.map((status) => (
          <span key={status.provider} className="inline-flex items-center gap-1.5">
            <FreshnessMark source={status.source} asOf={status.asOf} />
            <span className="text-ink-2">{status.label}</span>
            <span>
              · {SOURCE_LABEL[status.source].toLowerCase()}, {relativeTime(status.asOf)}
            </span>
          </span>
        ))}
        {fx.data && (
          <span className="inline-flex items-center gap-1.5">
            <span className="text-ink-2">FX</span>
            <span>· {describeRates(fx.data)}</span>
          </span>
        )}
      </p>
    </div>
  );
}
