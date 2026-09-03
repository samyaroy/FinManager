import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney, parseMoneyOrNull } from "../parse";
import type { PolicyDTO } from "../schema";
import type { Money } from "@/money/Money";

export type Policy = Omit<PolicyDTO, "cover" | "annualPremium" | "surrenderValue"> & {
  cover: Money;
  annualPremium: Money;
  /** Null for term and motor cover — there is nothing to surrender. */
  surrenderValue: Money | null;
};

export function useInsurance(kind?: PolicyDTO["kind"]) {
  return useQuery({
    queryKey: [...queryKeys.policies, kind ?? "*"],
    queryFn: async (): Promise<Policy[]> => {
      const rows = await request<PolicyDTO[]>("/v1/policies");
      return rows
        .filter((r) => !kind || r.kind === kind)
        .map((r) => ({
          ...r,
          cover: parseMoney(r.cover),
          annualPremium: parseMoney(r.annualPremium),
          surrenderValue: parseMoneyOrNull(r.surrenderValue),
        }));
    },
  });
}
