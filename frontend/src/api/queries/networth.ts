import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseFxRates, parseMoney, parseSourceStatus } from "../parse";
import type {
  AllocationEntryDTO,
  AttentionDTO,
  FxRateDTO,
  NetWorthDTO,
  ProviderHealthDTO,
  TrendPointDTO,
} from "../schema";
import type { Money } from "@/money/Money";
import type { AllocationPolicy } from "@/domain/allocation";

export type NetWorth = {
  investable: Money;
  totalIncludingAssets: Money;
  have: Money;
  owe: Money;
  invested: Money;
  dayChange: Money;
  dayChangePct: number;
  allTimeChange: Money;
  allTimeChangePct: number;
  xirrPct: number | null;
  target: Money;
  projectedTargetDate: string | null;
  asOf: string;
};

export function useNetWorth() {
  return useQuery({
    queryKey: queryKeys.networth.summary(),
    queryFn: async (): Promise<NetWorth> => {
      const dto = await request<NetWorthDTO>("/v1/networth");
      return {
        ...dto,
        investable: parseMoney(dto.investable),
        totalIncludingAssets: parseMoney(dto.totalIncludingAssets),
        have: parseMoney(dto.have),
        owe: parseMoney(dto.owe),
        invested: parseMoney(dto.invested),
        dayChange: parseMoney(dto.dayChange),
        allTimeChange: parseMoney(dto.allTimeChange),
        target: parseMoney(dto.target),
      };
    },
  });
}

export type AllocationEntry = {
  key: string;
  label: string;
  current: Money;
  invested: Money;
  gain: Money;
  gainPct: number;
  dayChange: Money;
  xirrPct: number | null;
  /**
   * A null `targetPct` on the wire becomes an untargeted policy here, which the
   * drift maths cannot accept. That is the type-level guard DESIGN.md §11 asks
   * for: a vehicle can never reach a drift bar.
   */
  allocation: AllocationPolicy;
};

export function useAllocation() {
  return useQuery({
    queryKey: queryKeys.networth.allocation(),
    queryFn: async (): Promise<AllocationEntry[]> => {
      const rows = await request<AllocationEntryDTO[]>("/v1/networth/allocation");
      return rows.map((dto) => ({
        key: dto.key,
        label: dto.label,
        current: parseMoney(dto.current),
        invested: parseMoney(dto.invested),
        gain: parseMoney(dto.gain),
        gainPct: dto.gainPct,
        dayChange: parseMoney(dto.dayChange),
        xirrPct: dto.xirrPct,
        allocation:
          dto.targetPct === null
            ? { targeted: false, reason: "Outside the allocation targets" }
            : { targeted: true, targetPct: dto.targetPct },
      }));
    },
  });
}

export type TrendPoint = { date: string; value: Money };

export function useTrend() {
  return useQuery({
    queryKey: queryKeys.networth.trend(),
    queryFn: async (): Promise<TrendPoint[]> => {
      const rows = await request<TrendPointDTO[]>("/v1/networth/trend");
      return rows.map((r) => ({ date: r.date, value: parseMoney(r.value) }));
    },
  });
}

export function useAttentionItems() {
  return useQuery({
    queryKey: queryKeys.networth.attention(),
    queryFn: () => request<AttentionDTO[]>("/v1/networth/attention"),
  });
}

export function useProviderHealth() {
  return useQuery({
    queryKey: queryKeys.providers.health,
    queryFn: async () => {
      const rows = await request<ProviderHealthDTO[]>("/v1/providers/health");
      return rows.map(parseSourceStatus);
    },
    // Ages are displayed, so this has to re-render even when nothing changed.
    refetchInterval: 30_000,
  });
}

export function useFxRates() {
  return useQuery({
    queryKey: queryKeys.providers.fx,
    queryFn: async () => parseFxRates(await request<FxRateDTO[]>("/v1/fx/rates")),
  });
}
