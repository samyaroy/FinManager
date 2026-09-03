import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { request } from "../client";
import { BALANCE_WRITE_INVALIDATIONS, queryKeys } from "../queryKeys";
import { parseMoney, parseMoneyOrNull } from "../parse";
import type { AccountDTO, NewSavingsAccountInput } from "../schema";
import type { Money } from "@/money/Money";
import { subtract, zero } from "@/money/Money";

export type Account = {
  id: string;
  institution: string;
  nickname: string;
  purpose: string;
  branch: string;
  holder: string;
  status: "active" | "dormant";
  balance: Money;
  /**
   * The same column meant two opposite things in the sheet. A *floor* is a
   * problem when breached; a *target* is normal to be below (PRODUCT.md §5.6).
   */
  thresholdMode: "floor" | "target";
  threshold: Money | null;
  /** Signed distance from the threshold. Null when none is set. */
  gap: Money | null;
  lastUpdated: string;
  categoryKey: string;
};

export function useAccounts() {
  return useQuery({
    queryKey: queryKeys.accounts.list(),
    queryFn: async (): Promise<Account[]> => {
      const rows = await request<AccountDTO[]>("/v1/accounts");
      return rows.map((dto) => {
        const balance = parseMoney(dto.balance);
        const threshold = parseMoneyOrNull(dto.threshold);
        return {
          ...dto,
          balance,
          threshold,
          gap: threshold ? subtract(balance, threshold) : null,
        };
      });
    },
  });
}

export function useCreateSavingsAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: NewSavingsAccountInput) =>
      request<{ id: string }>("/v1/accounts", { method: "POST", body: input }),
    onSuccess: () => {
      for (const key of BALANCE_WRITE_INVALIDATIONS) {
        queryClient.invalidateQueries({ queryKey: key });
      }
      toast.success("Savings account added");
    },
    onError: (error: Error) => toast.error(`Could not add account — ${error.message}`),
  });
}

/** Only operating accounts can breach: an accumulating account below target is fine. */
export function isBelowFloor(account: Account): boolean {
  if (account.thresholdMode !== "floor" || !account.threshold || !account.gap) return false;
  return account.gap.minor < zero().minor;
}
