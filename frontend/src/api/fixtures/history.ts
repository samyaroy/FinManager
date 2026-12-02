/**
 * Daily closes, holding values, the category split of net worth, analytics
 * and the price jobs' run log (DAILY_PRICE_HISTORY.md §4.8).
 *
 * Generated deterministically from HOLDINGS, so every series ends on the
 * price the holdings page shows: each walks back from it with seeded wobble.
 * The rules the real API keeps are kept here too:
 * - exchanges close on weekends, so equities have no weekend closes;
 * - crypto has a close every day;
 * - Dubai is priced by hand, so it has no daily closes at all.
 *
 * The fixture router ignores query strings. Per-instrument paths are
 * generated for every fixture holding.
 */

import type {
  AnalyticsPointDTO,
  AnalyticsSeriesDTO,
  CategoryTrendPointDTO,
  DailyPriceDTO,
  HoldingDTO,
  HoldingValuePointDTO,
  IngestRunDTO,
} from "../schema";
import { HOLDINGS } from "./portfolio";
import { daysAgo, m, seeded } from "./helpers";

const DAY = 86_400_000;
const HISTORY_DAYS = 120;
const LABELS: Record<string, string> = {
  "equity-indian": "Indian stocks",
  "equity-us": "US stocks",
  "equity-dubai": "Dubai stocks",
  crypto: "Crypto",
};

/** `back` calendar days before today, as YYYY-MM-DD (UTC, like the other fixtures). */
function day(back: number): string {
  return new Date(Date.now() - back * DAY).toISOString().slice(0, 10);
}

function isWeekend(date: string): boolean {
  const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

const CALENDAR: string[] = Array.from({ length: HISTORY_DAYS }, (_, i) => day(HISTORY_DAYS - 1 - i));

type Kind = "exchange" | "crypto" | "manual";

function kindOf(h: HoldingDTO): Kind {
  if (h.price.source === "MANUAL") return "manual";
  return h.instrument.exchange === "OTC" ? "crypto" : "exchange";
}

/** Closes oldest first, ending on today's price, moving a seeded ±1.2 % a session. */
function closesFor(h: HoldingDTO, index: number): Map<string, number> {
  if (kindOf(h) === "manual") return new Map();
  const sessions = CALENDAR.filter((d) => kindOf(h) === "crypto" || !isWeekend(d));
  const prices: number[] = [];
  let price = Number(h.price.price.amount);
  for (let i = sessions.length - 1; i >= 0; i--) {
    prices[i] = price; // walk back from today's price
    price = price / (1 + (seeded(index * 1_000 + i) - 0.5) * 0.024);
  }
  return new Map(sessions.map((date, i) => [date, prices[i]])); // oldest first
}

const places = (h: HoldingDTO) => (kindOf(h) === "crypto" ? 6 : 2);
const fxRate = (h: HoldingDTO) =>
  h.instrument.currency === "USD" ? 88.42 : h.instrument.currency === "AED" ? 24.07 : 1;

const CLOSES = new Map(HOLDINGS.map((h, i) => [h.instrument.uid, closesFor(h, i)]));

// ------------------------------------------------------------- daily closes

export const INSTRUMENT_PRICES: Record<string, DailyPriceDTO[]> = Object.fromEntries(
  HOLDINGS.map((h) => [
    `/v1/instruments/${h.instrument.uid}/prices`,
    [...(CLOSES.get(h.instrument.uid) ?? new Map<string, number>())].map(([date, close]) => ({
      date,
      close: close.toFixed(places(h)),
      adjClose: null,
      currency: h.instrument.currency,
      source: kindOf(h) === "crypto" ? "COINGECKO" : "YFINANCE",
      staleness: "EOD" as const,
    })),
  ]),
);

// ------------------------------------------------------------ holding values

function valuesFor(h: HoldingDTO): HoldingValuePointDTO[] {
  const closes = CLOSES.get(h.instrument.uid) ?? new Map<string, number>();
  const rate = fxRate(h);
  let last: [string, number] | null = null;
  return CALENDAR.map((date) => {
    const close = closes.get(date);
    if (close !== undefined) last = [date, close];
    const value = last ? Number(h.quantity) * last[1] * rate : null;
    return {
      date,
      quantity: h.quantity,
      close: last ? last[1].toFixed(places(h)) : null,
      closeDate: last ? last[0] : null,
      currency: h.instrument.currency,
      staleness: last ? ("EOD" as const) : null,
      fxRate: h.instrument.currency === "INR" ? null : rate.toFixed(4),
      valueInr: value === null ? null : value.toFixed(2),
      costBasisInr: h.invested.amount,
      missingPrice: last === null,
      missingFx: false,
      stalePrice: false,
    };
  });
}

const VALUES = new Map(HOLDINGS.map((h) => [h.instrument.uid, valuesFor(h)]));

export const HOLDING_VALUES: Record<string, HoldingValuePointDTO[]> = Object.fromEntries(
  HOLDINGS.map((h) => [
    `/v1/holdings/${h.instrument.uid}/value`,
    VALUES.get(h.instrument.uid) ?? [],
  ]),
);

// ------------------------------------------------- net worth by category

/** As the snapshot does it: a holding with no close is counted at cost, never 0. */
export const CATEGORY_TREND: CategoryTrendPointDTO[] = CALENDAR.map((date, i) => {
  const byCategory = new Map<string, number>();
  for (const h of HOLDINGS) {
    const point = VALUES.get(h.instrument.uid)?.[i];
    const value = Number(point?.valueInr ?? h.invested.amount);
    const key = h.instrument.categoryKey;
    byCategory.set(key, (byCategory.get(key) ?? 0) + value);
  }
  const total = [...byCategory.values()].reduce((a, b) => a + b, 0);
  return {
    date,
    total: m(total.toFixed(2)),
    categories: [...byCategory].map(([key, value]) => ({
      key,
      label: LABELS[key] ?? key,
      value: m(value.toFixed(2)),
    })),
  };
});

// ---------------------------------------------------------------- analytics

const RATIO = 10;
const priced = HOLDINGS.filter((h) => kindOf(h) !== "manual");
const totals = CALENDAR.map((_, i) =>
  priced.reduce((sum, h) => sum + Number(VALUES.get(h.instrument.uid)?.[i].valueInr ?? 0), 0),
);
const returns = totals.map((v, i) => (i === 0 ? null : v / totals[i - 1] - 1));
const growth: (number | null)[] = [];
returns.reduce<number>((g, r) => {
  const next = r === null ? g : g * (1 + r);
  growth.push(r === null ? null : next);
  return next;
}, 1);
let peak = 1;
const drawdown = growth.map((g) => {
  if (g === null) return null;
  peak = Math.max(peak, g);
  return g / peak - 1;
});

function volatility(window: number): (number | null)[] {
  return returns.map((_, i) => {
    if (i < window) return null;
    const slice = returns.slice(i - window + 1, i + 1) as number[];
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / (slice.length - 1);
    return Math.sqrt(variance) * Math.sqrt(365);
  });
}

const vol30 = volatility(30);
const vol90 = volatility(90);
const ratio = (x: number | null) => (x === null ? null : x.toFixed(RATIO));
const finalGrowth = growth[growth.length - 1];

export const ANALYTICS_SERIES: AnalyticsSeriesDTO = {
  scope: "total",
  key: null,
  startDate: CALENDAR[0],
  endDate: CALENDAR[CALENDAR.length - 1],
  twrr: ratio(finalGrowth === null ? null : finalGrowth - 1),
  maxDrawdown: ratio(Math.min(0, ...drawdown.filter((d): d is number => d !== null))),
  volatility30d: ratio(vol30[vol30.length - 1]),
  volatility90d: ratio(vol90[vol90.length - 1]),
  daysPerYear: 365,
  points: CALENDAR.map(
    (date, i): AnalyticsPointDTO => ({
      date,
      value: m(totals[i].toFixed(2)),
      netFlow: m("0.00"),
      dailyReturn: ratio(returns[i]),
      growth: ratio(growth[i]),
      drawdown: ratio(drawdown[i]),
      volatility30d: ratio(vol30[i]),
      volatility90d: ratio(vol90[i]),
    }),
  ),
  warnings: [
    `not priced daily, so left out: ${HOLDINGS.filter((h) => kindOf(h) === "manual")
      .map((h) => h.instrument.uid)
      .join(", ")}`,
  ],
};

// ----------------------------------------------------------------- run log

const run = (
  job: string,
  hoursAgo: number,
  status: IngestRunDTO["status"],
  rows: number,
  extra: Partial<IngestRunDTO> = {},
): IngestRunDTO => ({
  id: `run-${job}-${hoursAgo}`,
  job,
  startedAt: daysAgo(hoursAgo / 24),
  finishedAt: daysAgo(hoursAgo / 24 - 0.0005),
  status,
  firstDate: day(Math.ceil(hoursAgo / 24)),
  lastDate: day(Math.ceil(hoursAgo / 24)),
  rowsUpserted: rows,
  symbolsMissing: [],
  warnings: [],
  error: null,
  ...extra,
});

/** Newest first, as the API returns it. */
export const INGEST_RUNS: IngestRunDTO[] = [
  run("snapshot-networth", 2, "OK", 1),
  run("eod-us", 3, "OK", 4),
  run("eod-crypto", 5, "OK", 3),
  run("eod-mf", 11, "PARTIAL", 7, {
    symbolsMissing: ["mf-3"],
    warnings: ["mf-3 (900003): no NAVs in range"],
  }),
  run("fx-daily", 13, "OK", 2),
  run("eod-in", 16, "OK", 6),
  run("eod-sgb", 17, "OK", 1),
  run("catch-up", 20, "FAILED", 0, { error: "eod-us: ConnectError: network unreachable" }),
];
