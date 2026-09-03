import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney, parseMoneyOrNull } from "../parse";
import type {
  AdvanceTaxRungDTO,
  ForeignAssetDTO,
  TaxDocumentDTO,
  TaxSourceDTO,
} from "../schema";
import type { Money } from "@/money/Money";

export type TaxSource = Omit<TaxSourceDTO, "projectedFy" | "tdsThreshold" | "tdsSoFar"> & {
  projectedFy: Money;
  tdsThreshold: Money | null;
  tdsSoFar: Money;
};

export function useTaxSources(fy: string) {
  return useQuery({
    queryKey: queryKeys.tax.sources(fy),
    queryFn: async (): Promise<TaxSource[]> => {
      const rows = await request<TaxSourceDTO[]>(`/v1/tax/sources?fy=${fy}`);
      return rows.map((r) => ({
        ...r,
        projectedFy: parseMoney(r.projectedFy),
        tdsThreshold: parseMoneyOrNull(r.tdsThreshold),
        tdsSoFar: parseMoney(r.tdsSoFar),
      }));
    },
  });
}

export type AdvanceTaxRung = Omit<AdvanceTaxRungDTO, "due" | "paid"> & {
  due: Money;
  paid: Money;
};

export function useAdvanceTax(fy: string) {
  return useQuery({
    queryKey: queryKeys.tax.advance(fy),
    queryFn: async (): Promise<AdvanceTaxRung[]> => {
      const rows = await request<AdvanceTaxRungDTO[]>(`/v1/tax/advance?fy=${fy}`);
      return rows.map((r) => ({ ...r, due: parseMoney(r.due), paid: parseMoney(r.paid) }));
    },
  });
}

export type ForeignAsset = Omit<
  ForeignAssetDTO,
  "peakValue" | "closingValue" | "incomeAccrued"
> & { peakValue: Money; closingValue: Money; incomeAccrued: Money };

/**
 * Schedule FA is reported on the *calendar* year while everything else runs
 * Apr–Mar, so this hook is keyed by year, not by FY. Every view that shows it
 * has to label it as such (DESIGN.md §8.4).
 */
export function useForeignAssets(calendarYear: number) {
  return useQuery({
    queryKey: queryKeys.tax.foreignAssets(calendarYear),
    queryFn: async (): Promise<ForeignAsset[]> => {
      const rows = await request<ForeignAssetDTO[]>(`/v1/tax/foreign-assets?cy=${calendarYear}`);
      return rows.map((r) => ({
        ...r,
        peakValue: parseMoney(r.peakValue),
        closingValue: parseMoney(r.closingValue),
        incomeAccrued: parseMoney(r.incomeAccrued),
      }));
    },
  });
}

export function useTaxDocuments(fy: string) {
  return useQuery({
    queryKey: queryKeys.tax.documents(fy),
    queryFn: () => request<TaxDocumentDTO[]>(`/v1/tax/documents?fy=${fy}`),
  });
}
