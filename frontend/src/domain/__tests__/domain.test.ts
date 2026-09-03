import { describe, expect, it } from "vitest";
import { checkDigit, isValidIsin, isinCountry } from "../isin";
import {
  currentFinancialYear,
  financialYear,
  financialYearOf,
  fractionElapsed,
  fyMonths,
  scheduleFACalendarYear,
  advanceTaxDueDates,
} from "../financialYear";
import { ageOf, isStale, relativeTime } from "../freshness";
import { buildAllocationRows, driftBand, driftOf, rebalanceDelta } from "../allocation";
import { xirr } from "../xirr";
import { money, toNumber } from "@/money/Money";

describe("ISIN check digit", () => {
  it("accepts real ISINs", () => {
    // Reliance Industries, Apple, and an SGB series.
    expect(isValidIsin("INE002A01018")).toBe(true);
    expect(isValidIsin("US0378331005")).toBe(true);
    expect(isValidIsin("GB0002634946")).toBe(true);
  });

  it("rejects a wrong check digit", () => {
    expect(isValidIsin("INE002A01019")).toBe(false);
    expect(isValidIsin("US0378331004")).toBe(false);
  });

  it("rejects a malformed shape", () => {
    expect(isValidIsin("INE002A0101")).toBe(false); // too short
    expect(isValidIsin("1NE002A01018")).toBe(false); // digits in the country code
    expect(isValidIsin("")).toBe(false);
  });

  it("computes the digit for a body", () => {
    expect(checkDigit("US037833100")).toBe(5);
  });

  it("reads the country", () => {
    expect(isinCountry("US0378331005")).toBe("US");
    expect(isinCountry("nonsense")).toBe(null);
  });
});

describe("financial year boundaries", () => {
  it("puts 31 March in the closing FY", () => {
    expect(financialYearOf("2026-03-31").label).toBe("FY2025-26");
  });

  it("puts 1 April in the opening FY", () => {
    expect(financialYearOf("2026-04-01").label).toBe("FY2026-27");
  });

  it("labels the year with a two-digit tail", () => {
    expect(financialYear(2025).label).toBe("FY2025-26");
    expect(financialYear(2099).label).toBe("FY2099-00");
  });

  it("spans 1 April to 31 March", () => {
    const fy = financialYear(2025);
    expect(fy.start).toBe("2025-04-01");
    expect(fy.end).toBe("2026-03-31");
  });

  it("measures elapsed fraction, clamped at both ends", () => {
    const fy = financialYear(2025);
    expect(fractionElapsed(fy, new Date("2025-03-01"))).toBe(0);
    expect(fractionElapsed(fy, new Date("2027-01-01"))).toBe(1);
    expect(fractionElapsed(fy, new Date("2025-10-01"))).toBeCloseTo(0.5, 1);
  });

  it("orders the twelve months from April", () => {
    const months = fyMonths(financialYear(2025));
    expect(months).toHaveLength(12);
    expect(months[0].iso).toBe("2025-04");
    expect(months[11].iso).toBe("2026-03");
  });

  it("uses the calendar year for Schedule FA, not the FY", () => {
    const cy = scheduleFACalendarYear(financialYear(2025));
    expect(cy.label).toBe("CY2025");
    expect(cy.start).toBe("2025-01-01");
    expect(cy.end).toBe("2025-12-31");
  });

  it("dates the March advance-tax instalment in the following calendar year", () => {
    const dates = advanceTaxDueDates(financialYear(2025));
    expect(dates[0].date).toBe("2025-06-15");
    expect(dates[3].date).toBe("2026-03-15");
    expect(dates.map((d) => d.cumulativePct)).toEqual([15, 45, 75, 100]);
  });

  it("derives the current FY from the clock", () => {
    expect(currentFinancialYear(new Date("2026-01-15")).label).toBe("FY2025-26");
  });
});

describe("freshness", () => {
  const now = new Date("2025-09-02T10:00:00Z");

  it("phrases ages the way the freshness bar does", () => {
    expect(relativeTime("2025-09-02T09:59:46Z", now)).toBe("14s ago");
    expect(relativeTime("2025-09-02T09:45:00Z", now)).toBe("15 min ago");
    expect(relativeTime("2025-08-27T10:00:00Z", now)).toBe("6 days ago");
  });

  it("clamps clock skew rather than reporting a negative age", () => {
    expect(ageOf("2025-09-02T11:00:00Z", now)).toBe(0);
  });

  it("holds live and manual values to different staleness thresholds", () => {
    const tenMinutesAgo = "2025-09-02T09:50:00Z";
    expect(isStale({ source: "LIVE", asOf: tenMinutesAgo }, now)).toBe(true);
    expect(isStale({ source: "MANUAL", asOf: tenMinutesAgo }, now)).toBe(false);
  });
});

describe("allocation", () => {
  const total = money("1000000");
  const entries = [
    { key: "mf", label: "Mutual funds", current: money("300000"), allocation: { targeted: true, targetPct: 25 } as const },
    { key: "savings", label: "Savings", current: money("100000"), allocation: { targeted: true, targetPct: 10 } as const },
    { key: "vehicles", label: "Vehicles", current: money("600000"), allocation: { targeted: false, reason: "Depreciating" } as const },
  ];

  it("excludes untargeted categories from the drift table", () => {
    const rows = buildAllocationRows(entries, total);
    expect(rows.map((r) => r.key)).not.toContain("vehicles");
  });

  it("sorts by absolute drift", () => {
    const rows = buildAllocationRows(entries, total);
    expect(rows[0].key).toBe("mf"); // +5pp beats savings' 0pp
    expect(driftOf(rows[0])).toBeCloseTo(5, 6);
  });

  it("computes the rupees a sleeve is away from target", () => {
    const rows = buildAllocationRows(entries, total);
    expect(toNumber(rebalanceDelta(rows[0], total))).toBeCloseTo(50_000, 2);
  });

  it("bands drift by magnitude, not direction", () => {
    expect(driftBand(2.4)).toBe("notable");
    expect(driftBand(-2.4)).toBe("notable");
    expect(driftBand(0.8)).toBe("slight");
    expect(driftBand(0.2)).toBe("quiet");
  });
});

describe("xirr", () => {
  it("returns ~10% for a one-year 10% gain", () => {
    const rate = xirr([
      { date: "2024-04-01", amount: -100000 },
      { date: "2025-04-01", amount: 110000 },
    ]);
    expect(rate).not.toBeNull();
    expect(rate!).toBeCloseTo(10, 0);
  });

  it("returns null when there is no sign change", () => {
    expect(
      xirr([
        { date: "2024-04-01", amount: -100 },
        { date: "2025-04-01", amount: -100 },
      ]),
    ).toBeNull();
  });

  it("returns null for a single flow rather than a fake 0%", () => {
    expect(xirr([{ date: "2024-04-01", amount: -100 }])).toBeNull();
  });
});
