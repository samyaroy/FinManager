import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { request } from "../client";
import { BALANCE_WRITE_INVALIDATIONS, queryKeys } from "../queryKeys";
import { parseMoney } from "../parse";
import type { BalancePointDTO } from "../schema";
import type { Money } from "@/money/Money";

export type BalancePoint = { month: string; accountId: string; balance: Money };

/**
 * Balance is an append-only series, not a cell that gets overwritten
 * (PRODUCT.md §1) — which is the only reason it can be plotted at all.
 */
export function useBalanceHistory() {
  return useQuery({
    queryKey: queryKeys.balances.history(),
    queryFn: async (): Promise<BalancePoint[]> => {
      const rows = await request<BalancePointDTO[]>("/v1/balances/history");
      return rows.map((r) => ({ ...r, balance: parseMoney(r.balance) }));
    },
  });
}

export type RecordBalancesInput = { balances: { accountId: string; amount: string }[] };

/** Appends one snapshot per account. Confirms with a toast naming what changed. */
export function useRecordBalances() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordBalancesInput) =>
      request("/v1/balances", { method: "POST", body: input }),
    onSuccess: (_data, input) => {
      for (const key of BALANCE_WRITE_INVALIDATIONS) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      const count = input.balances.length;
      toast.success(`Balances recorded for ${count} ${count === 1 ? "account" : "accounts"}`);
    },
    onError: (error: Error) => toast.error(`Could not record balances — ${error.message}`),
  });
}
