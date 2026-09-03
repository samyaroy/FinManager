import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney } from "../parse";
import type { PayoutFrequency, ScheduleDTO, ScheduledPaymentDTO } from "../schema";
import type { Money } from "@/money/Money";

export const FREQUENCY_LABEL: Record<PayoutFrequency, string> = {
  monthly: "Monthly",
  quarterly: "Quarterly",
  half_yearly: "Half-yearly",
  annual: "Annual",
  on_maturity: "On maturity",
};

export type Schedule = Omit<ScheduleDTO, "basis" | "perPayment" | "postedThisFy"> & {
  basis: Money;
  perPayment: Money;
  postedThisFy: Money;
};

/**
 * Log once, derive forever (PRODUCT.md §2): principal, rate, frequency and
 * tenure generate every future payment, so a year of coupons is one entry.
 */
export function useGeneratedSchedules() {
  return useQuery({
    queryKey: queryKeys.schedules.list(),
    queryFn: async (): Promise<Schedule[]> => {
      const rows = await request<ScheduleDTO[]>("/v1/schedules");
      return rows.map((r) => ({
        ...r,
        basis: parseMoney(r.basis),
        perPayment: parseMoney(r.perPayment),
        postedThisFy: parseMoney(r.postedThisFy),
      }));
    },
  });
}

export type ScheduledPayment = Omit<ScheduledPaymentDTO, "amount"> & { amount: Money };

/** Every scheduled credit to 31 March, taxable and exempt distinguished. */
export function useScheduledPayments() {
  return useQuery({
    queryKey: queryKeys.schedules.payments(),
    queryFn: async (): Promise<ScheduledPayment[]> => {
      const rows = await request<ScheduledPaymentDTO[]>("/v1/schedules/payments");
      return rows.map((r) => ({ ...r, amount: parseMoney(r.amount) }));
    },
  });
}
