import { create } from "zustand";
import { persist } from "zustand/middleware";

/** Theme follows the system unless explicitly set (PRODUCT.md §9). */
export type ThemeChoice = "system" | "light" | "dark";

type ThemeState = {
  choice: ThemeChoice;
  setChoice: (choice: ThemeChoice) => void;
  cycle: () => void;
};

export const useThemeStore = create<ThemeState>()(
  persist(
    (set, get) => ({
      choice: "system",
      setChoice: (choice) => set({ choice }),
      cycle: () => {
        const order: ThemeChoice[] = ["system", "light", "dark"];
        const next = order[(order.indexOf(get().choice) + 1) % order.length];
        set({ choice: next });
      },
    }),
    { name: "supermoney.theme" },
  ),
);

/** Resolve a choice against the OS preference and stamp `.dark` on <html>. */
export function applyTheme(choice: ThemeChoice) {
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = choice === "dark" || (choice === "system" && prefersDark);
  document.documentElement.classList.toggle("dark", dark);
}
