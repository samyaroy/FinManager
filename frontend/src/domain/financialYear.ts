/**
 * Indian financial year: 1 April to 31 March.
 *
 * The 31 March / 1 April boundary is the second of the README's three
 * plausible-wrong-answer areas. Schedule FA is the exception — it runs on the
 * calendar year, and every view that shows it has to say so (DESIGN.md §8.4).
 */

/** "FY2025-26" — the label; the year number is the starting calendar year. */
export type FinancialYear = {
  /** Calendar year the FY starts in. FY2025-26 → 2025. */
  readonly startYear: number;
  readonly label: string;
  /** ISO date of 1 April. */
  readonly start: string;
  /** ISO date of 31 March. */
  readonly end: string;
};

export function financialYear(startYear: number): FinancialYear {
  return {
    startYear,
    label: `FY${startYear}-${String((startYear + 1) % 100).padStart(2, "0")}`,
    start: `${startYear}-04-01`,
    end: `${startYear + 1}-03-31`,
  };
}

/** The FY a date falls in. 31 Mar 2026 is FY2025-26; 1 Apr 2026 is FY2026-27. */
export function financialYearOf(date: Date | string): FinancialYear {
  const d = typeof date === "string" ? new Date(`${date}T00:00:00`) : date;
  const month = d.getMonth(); // 0 = January
  const year = d.getFullYear();
  return financialYear(month >= 3 ? year : year - 1);
}

export function currentFinancialYear(now: Date = new Date()): FinancialYear {
  return financialYearOf(now);
}

/** The selector's options: the current FY plus `count` prior years. */
export function recentFinancialYears(count = 4, now: Date = new Date()): FinancialYear[] {
  const current = currentFinancialYear(now);
  return Array.from({ length: count + 1 }, (_, i) => financialYear(current.startYear - i));
}

export function isWithinFY(date: string, fy: FinancialYear): boolean {
  return date >= fy.start && date <= fy.end;
}

/** 0–1, how far through the FY we are. Drives the year-elapsed bar. */
export function fractionElapsed(fy: FinancialYear, now: Date = new Date()): number {
  const start = new Date(`${fy.start}T00:00:00`).getTime();
  const end = new Date(`${fy.end}T23:59:59`).getTime();
  const t = now.getTime();
  if (t <= start) return 0;
  if (t >= end) return 1;
  return (t - start) / (end - start);
}

/** The twelve months of an FY in order, April first. */
export function fyMonths(fy: FinancialYear): { label: string; iso: string }[] {
  return Array.from({ length: 12 }, (_, i) => {
    const month = (3 + i) % 12;
    const year = fy.startYear + (month < 3 ? 1 : 0);
    const iso = `${year}-${String(month + 1).padStart(2, "0")}`;
    return {
      label: new Date(year, month, 1).toLocaleDateString("en-IN", { month: "short" }),
      iso,
    };
  });
}

// ------------------------------------------------------- calendar year (FA)

/**
 * Schedule FA reports on the calendar year while everything else is Apr–Mar.
 * Wherever this is used the label must say "calendar year" (PRODUCT.md §6.4).
 */
export type CalendarYear = { readonly year: number; readonly label: string; start: string; end: string };

export function calendarYear(year: number): CalendarYear {
  return {
    year,
    label: `CY${year}`,
    start: `${year}-01-01`,
    end: `${year}-12-31`,
  };
}

/**
 * The calendar year Schedule FA covers for a given FY. The FY ending 31 Mar 2026
 * discloses the calendar year that closed inside it — 2025.
 */
export function scheduleFACalendarYear(fy: FinancialYear): CalendarYear {
  return calendarYear(fy.startYear);
}

// ------------------------------------------------------------ advance tax

/** The four instalments and their cumulative percentages. PRODUCT.md §6.4. */
export const ADVANCE_TAX_INSTALMENTS = [
  { label: "15 Jun", cumulativePct: 15, monthDay: "06-15" },
  { label: "15 Sep", cumulativePct: 45, monthDay: "09-15" },
  { label: "15 Dec", cumulativePct: 75, monthDay: "12-15" },
  { label: "15 Mar", cumulativePct: 100, monthDay: "03-15" },
] as const;

export function advanceTaxDueDates(fy: FinancialYear): { label: string; date: string; cumulativePct: number }[] {
  return ADVANCE_TAX_INSTALMENTS.map((i) => {
    const year = i.monthDay === "03-15" ? fy.startYear + 1 : fy.startYear;
    return { label: i.label, date: `${year}-${i.monthDay}`, cumulativePct: i.cumulativePct };
  });
}

/** Advance tax only applies above this liability. Stated in the UI, not a footnote. */
export const ADVANCE_TAX_THRESHOLD = 10_000;
