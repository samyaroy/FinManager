import { useMemo, useState } from "react";
import type { Holding } from "@/domain/instrument";

/** Filter by broker or asset class; tables sort separately (PRODUCT.md §9). */
export function useHoldingFilters(holdings: readonly Holding[]) {
  const [broker, setBroker] = useState<string>("all");
  const [query, setQuery] = useState("");

  const brokers = useMemo(
    () => ["all", ...[...new Set(holdings.map((h) => h.broker))].sort()],
    [holdings],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return holdings.filter((holding) => {
      if (broker !== "all" && holding.broker !== broker) return false;
      if (!needle) return true;
      // Searchable by name, ticker or ISIN — the three ways you'd look for one.
      return [holding.instrument.name, holding.instrument.ticker, holding.instrument.isin]
        .filter(Boolean)
        .some((field) => field!.toLowerCase().includes(needle));
    });
  }, [holdings, broker, query]);

  return { broker, setBroker, brokers, query, setQuery, filtered };
}
