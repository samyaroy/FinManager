import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney } from "../parse";
import type { TransactionDTO } from "../schema";
import type { Money } from "@/money/Money";

export type Transaction = Omit<TransactionDTO, "amount"> & { amount: Money };

/** The ledger. Everything else in the app is derived from it (PRODUCT.md §2). */
export function useTransactions() {
  return useQuery({
    queryKey: queryKeys.transactions.list(),
    queryFn: async (): Promise<Transaction[]> => {
      const rows = await request<TransactionDTO[]>("/v1/transactions");
      return rows
        .map((r) => ({ ...r, amount: parseMoney(r.amount) }))
        .sort((a, b) => b.date.localeCompare(a.date));
    },
  });
}

export type NewTransaction = {
  date: string;
  kind: TransactionDTO["kind"];
  instrument: string | null;
  broker: string;
  quantity: string | null;
  amount: string;
  note: string;
  categoryKey: string;
};

export function useAddTransaction() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewTransaction) =>
      request("/v1/transactions", { method: "POST", body: input }),
    onSuccess: (_data, input) => {
      // A transaction moves holdings, cost basis and every category total.
      queryClient.invalidateQueries({ queryKey: queryKeys.transactions.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.holdings.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.networth.all });
      toast.success(`${input.kind} recorded — ${input.instrument ?? input.broker}`);
    },
    onError: (error: Error) => toast.error(`Could not record it — ${error.message}`),
  });
}
