import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney } from "../parse";
import type { CalendarEventDTO } from "../schema";
import type { Money } from "@/money/Money";

export type CalendarEvent = Omit<CalendarEventDTO, "amount"> & { amount: Money };

/**
 * Money in and money out come from one endpoint on purpose. Maturities,
 * renewals and tax instalments were on four different pages in the sheet; the
 * whole point is that they now share a clock (PRODUCT.md §5.7).
 */
export function useCalendar() {
  return useQuery({
    queryKey: queryKeys.calendar,
    queryFn: async (): Promise<CalendarEvent[]> => {
      const rows = await request<CalendarEventDTO[]>("/v1/calendar");
      return rows
        .map((r) => ({ ...r, amount: parseMoney(r.amount) }))
        .sort((a, b) => a.date.localeCompare(b.date));
    },
  });
}
