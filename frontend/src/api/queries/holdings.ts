import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseHolding, parseMoney } from "../parse";
import type { BrokerRollupDTO, HoldingDTO, ReconciliationDTO, SplitPositionDTO } from "../schema";
import type { Holding } from "@/domain/instrument";
import { quantity } from "@/money/Quantity";

/** Every priced position, optionally narrowed to one category. */
export function useHoldings(categoryKey?: string) {
  return useQuery({
    queryKey: queryKeys.holdings.list(categoryKey),
    queryFn: async (): Promise<Holding[]> => {
      const rows = await request<HoldingDTO[]>("/v1/holdings");
      return rows
        .filter((r) => !categoryKey || r.instrument.categoryKey === categoryKey)
        .map(parseHolding);
    },
  });
}

export function useBrokerRollup() {
  return useQuery({
    queryKey: queryKeys.brokers.rollup(),
    queryFn: async () => {
      const rows = await request<BrokerRollupDTO[]>("/v1/brokers/rollup");
      return rows.map((r) => ({
        ...r,
        invested: parseMoney(r.invested),
        current: parseMoney(r.current),
        pnl: parseMoney(r.pnl),
      }));
    },
  });
}

/** Instruments held at more than one broker — the figure a sheet cannot produce. */
export function useSplitPositions() {
  return useQuery({
    queryKey: queryKeys.brokers.splits(),
    queryFn: async () => {
      const rows = await request<SplitPositionDTO[]>("/v1/brokers/split-positions");
      return rows.map((r) => ({
        ...r,
        totalQuantity: quantity(r.totalQuantity),
        blendedAverageCost: parseMoney(r.blendedAverageCost),
        legs: r.legs.map((leg) => ({
          ...leg,
          quantity: quantity(leg.quantity),
          averageCost: parseMoney(leg.averageCost),
        })),
      }));
    },
  });
}

/** Ledger totals against the old sheet, so import discrepancies are visible. */
export function useReconciliation() {
  return useQuery({
    queryKey: queryKeys.brokers.reconciliation(),
    queryFn: async () => {
      const rows = await request<ReconciliationDTO[]>("/v1/brokers/reconciliation");
      return rows.map((r) => ({
        ...r,
        ledger: parseMoney(r.ledger),
        sheet: parseMoney(r.sheet),
      }));
    },
  });
}
