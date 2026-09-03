import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * The two modes answer different questions and want different furniture
 * (PRODUCT.md §3). The mode itself lives in the URL's first segment, so it
 * survives a refresh and is linkable; this store only remembers which tab each
 * mode was last on, so switching back returns you where you were.
 */
export type Mode = "networth" | "income";

export const MODE_LABEL: Record<Mode, string> = {
  networth: "Net worth",
  income: "Income",
};

export const NETWORTH_TABS = [
  { key: "overview", label: "Overview", path: "" },
  { key: "holdings", label: "Holdings", path: "holdings" },
  { key: "brokers", label: "Brokers", path: "brokers" },
  { key: "assets", label: "Assets", path: "assets" },
  { key: "insurance", label: "Insurance", path: "insurance" },
  { key: "balances", label: "Balances", path: "balances" },
  { key: "calendar", label: "Calendar", path: "calendar" },
  { key: "transactions", label: "Transactions", path: "transactions" },
] as const;

export const INCOME_TABS = [
  { key: "summary", label: "FY summary", path: "" },
  { key: "log", label: "Income log", path: "log" },
  { key: "schedules", label: "Auto-schedules", path: "schedules" },
  { key: "tax", label: "TDS & tax", path: "tax" },
] as const;

export function tabsFor(mode: Mode) {
  return mode === "networth" ? NETWORTH_TABS : INCOME_TABS;
}

type ModeState = {
  lastPath: Record<Mode, string>;
  rememberPath: (mode: Mode, path: string) => void;
};

export const useModeStore = create<ModeState>()(
  persist(
    (set) => ({
      lastPath: { networth: "", income: "" },
      rememberPath: (mode, path) =>
        set((state) => ({ lastPath: { ...state.lastPath, [mode]: path } })),
    }),
    { name: "supermoney.mode" },
  ),
);
