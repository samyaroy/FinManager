import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import {
  currentFinancialYear,
  financialYear,
  recentFinancialYears,
  type FinancialYear,
} from "@/domain/financialYear";

/**
 * The selected financial year. Income mode only — net worth is "as at a moment"
 * and has no year selector (PRODUCT.md §3).
 */
type FYContextValue = {
  fy: FinancialYear;
  options: FinancialYear[];
  setStartYear: (startYear: number) => void;
};

const FYContext = createContext<FYContextValue | null>(null);

export function FYProvider({ children }: { children: ReactNode }) {
  const [startYear, setStartYear] = useState(() => currentFinancialYear().startYear);

  const value = useMemo<FYContextValue>(
    () => ({
      fy: financialYear(startYear),
      options: recentFinancialYears(4),
      setStartYear,
    }),
    [startYear],
  );

  return <FYContext.Provider value={value}>{children}</FYContext.Provider>;
}

export function useFY(): FYContextValue {
  const context = useContext(FYContext);
  if (!context) throw new Error("useFY must be used inside FYProvider");
  return context;
}
