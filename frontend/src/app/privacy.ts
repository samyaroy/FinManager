import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Mode } from "./mode";

/**
 * Blur is one class on `<body>` plus `data-blurable` on every sensitive value
 * (DESIGN.md §6). Layout is unchanged when it toggles, so nothing reflows.
 *
 * Income mode defaults the blur **on** — salary on screen is a different risk
 * from a portfolio weight on screen.
 */
type PrivacyState = {
  blurred: boolean;
  /** Set once the user touches the toggle; before that the mode default wins. */
  userSet: boolean;
  toggle: () => void;
  setBlurred: (blurred: boolean) => void;
  applyModeDefault: (mode: Mode) => void;
};

export const usePrivacyStore = create<PrivacyState>()(
  persist(
    (set, get) => ({
      blurred: false,
      userSet: false,
      toggle: () => set({ blurred: !get().blurred, userSet: true }),
      setBlurred: (blurred) => set({ blurred, userSet: true }),
      applyModeDefault: (mode) => {
        if (get().userSet) return;
        set({ blurred: mode === "income" });
      },
    }),
    { name: "supermoney.privacy", partialize: (s) => ({ blurred: s.blurred, userSet: s.userSet }) },
  ),
);
