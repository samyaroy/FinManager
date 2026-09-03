import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { request } from "../client";
import { INCOME_WRITE_INVALIDATIONS, queryKeys } from "../queryKeys";
import { parseMoney } from "../parse";
import type { IncomeEntryDTO, IncomeKind, IncomeSummaryDTO } from "../schema";
import type { Money } from "@/money/Money";

export type IncomeEntry = Omit<IncomeEntryDTO, "gross" | "tds" | "net"> & {
  gross: Money;
  tds: Money;
  net: Money;
};

export const INCOME_KIND_LABEL: Record<IncomeKind, string> = {
  salary: "Salary",
  professional: "Professional",
  interest: "Interest",
  coupon: "Coupon",
  dividend: "Dividend",
  capital_gain: "Capital gain",
  reimbursement: "Reimbursement",
  other: "Other",
};

export function useIncomeLog(fy: string) {
  return useQuery({
    queryKey: queryKeys.income.log(fy),
    queryFn: async (): Promise<IncomeEntry[]> => {
      const rows = await request<IncomeEntryDTO[]>(`/v1/income/log?fy=${fy}`);
      return rows.map((r) => ({
        ...r,
        gross: parseMoney(r.gross),
        tds: parseMoney(r.tds),
        net: parseMoney(r.net),
      }));
    },
  });
}

export type IncomeSummary = {
  fy: string;
  grossLogged: Money;
  taxable: Money;
  tdsDeducted: Money;
  autoPosted: Money;
  advanceTaxPaid: Money;
  netOfTds: Money;
  projectedLanding: Money;
  byKind: { kind: IncomeKind; label: string; amount: Money }[];
  byMonth: { month: string; label: string; amount: Money }[];
};

export function useIncomeSummary(fy: string) {
  return useQuery({
    queryKey: queryKeys.income.summary(fy),
    queryFn: async (): Promise<IncomeSummary> => {
      const dto = await request<IncomeSummaryDTO>(`/v1/income/summary?fy=${fy}`);
      return {
        ...dto,
        grossLogged: parseMoney(dto.grossLogged),
        taxable: parseMoney(dto.taxable),
        tdsDeducted: parseMoney(dto.tdsDeducted),
        autoPosted: parseMoney(dto.autoPosted),
        advanceTaxPaid: parseMoney(dto.advanceTaxPaid),
        netOfTds: parseMoney(dto.netOfTds),
        projectedLanding: parseMoney(dto.projectedLanding),
        byKind: dto.byKind.map((k) => ({ ...k, amount: parseMoney(k.amount) })),
        byMonth: dto.byMonth.map((k) => ({ ...k, amount: parseMoney(k.amount) })),
      };
    },
  });
}

export type LogIncomeInput = {
  date: string;
  kind: IncomeKind;
  payer: string;
  gross: string;
  tdsSection: string | null;
  tds: string;
  taxable: boolean;
  note: string;
};

export function useLogIncome() {
  const queryClient = useQueryClient();
  return useMutation({
    // Income is hand-logged, so it always posts with origin "manual"; anything
    // marked "auto" comes from a schedule the server generated.
    mutationFn: (input: LogIncomeInput) =>
      request("/v1/income/log", { method: "POST", body: { ...input, origin: "manual" } }),
    onSuccess: (_data, input) => {
      for (const key of INCOME_WRITE_INVALIDATIONS) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      toast.success(`${INCOME_KIND_LABEL[input.kind]} from ${input.payer} logged`);
    },
    onError: (error: Error) => toast.error(`Could not log it — ${error.message}`),
  });
}
