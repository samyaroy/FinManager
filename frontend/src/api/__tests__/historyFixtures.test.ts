import { describe, expect, it } from "vitest";
import { FIXTURES } from "../fixtures";
import { HOLDINGS } from "../fixtures/portfolio";
import type {
  AnalyticsSeriesDTO,
  DailyPriceDTO,
  HoldingValuePointDTO,
  IngestRunDTO,
} from "../schema";

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const prices = (uid: string) => FIXTURES[`/v1/instruments/${uid}/prices`] as DailyPriceDTO[];
const values = (uid: string) => FIXTURES[`/v1/holdings/${uid}/value`] as HoldingValuePointDTO[];

describe("price-history fixtures keep the API's rules", () => {
  it("serves closes and values for every fixture holding", () => {
    for (const h of HOLDINGS) {
      expect(prices(h.instrument.uid)).toBeDefined();
      expect(values(h.instrument.uid)).toBeDefined();
    }
  });

  it("stores no weekend close for an exchange, and one every day for crypto", () => {
    const equity = HOLDINGS.find((h) => h.instrument.exchange === "NSE")!;
    const crypto = HOLDINGS.find((h) => h.instrument.exchange === "OTC")!;
    expect(prices(equity.instrument.uid).some((p) => [0, 6].includes(weekday(p.date)))).toBe(false);
    expect(prices(crypto.instrument.uid).some((p) => [0, 6].includes(weekday(p.date)))).toBe(true);
  });

  it("ends each series on the price the holdings page shows", () => {
    const equity = HOLDINGS.find((h) => h.instrument.exchange === "NSE")!;
    const series = prices(equity.instrument.uid);
    expect(Number(series[series.length - 1].close)).toBeCloseTo(
      Number(equity.price.price.amount),
      2,
    );
  });

  it("never values a hand-priced holding at zero", () => {
    const manual = HOLDINGS.find((h) => h.price.source === "MANUAL")!;
    for (const point of values(manual.instrument.uid)) {
      expect(point.valueInr).toBeNull();
      expect(point.missingPrice).toBe(true);
    }
  });

  it("carries a weekend value on Friday's close", () => {
    const equity = HOLDINGS.find((h) => h.instrument.exchange === "NSE")!;
    const saturday = values(equity.instrument.uid).find((p) => weekday(p.date) === 6)!;
    expect(saturday.closeDate).not.toBe(saturday.date);
    expect(weekday(saturday.closeDate!)).toBe(5);
  });

  it("sends ratios and money as strings, never numbers", () => {
    const series = FIXTURES["/v1/analytics/series"] as AnalyticsSeriesDTO;
    expect(typeof series.twrr).toBe("string");
    expect(series.points.every((p) => p.dailyReturn === null || typeof p.dailyReturn === "string")).toBe(true);
    expect(series.warnings.join(" ")).toMatch(/left out/);
  });

  it("lists runs newest first", () => {
    const runs = FIXTURES["/v1/ingest/runs"] as IngestRunDTO[];
    const started = runs.map((r) => Date.parse(r.startedAt));
    expect([...started].sort((a, b) => b - a)).toEqual(started);
  });
});
