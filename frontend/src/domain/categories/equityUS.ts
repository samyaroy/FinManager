import { useHoldings } from "@/api/queries/holdings";
import type { Holding } from "@/domain/instrument";
import { percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { cash, cashNative, delta, instrument, isin, qty, text } from "./cells";
import { defineCategory } from "./types";

export const equityUS = defineCategory<Holding>({
  key: "equity-us",
  title: "US stocks",
  subtitle: "NASDAQ and NYSE, held under the LRS",
  group: "investable",
  accent: "cat-equity-us",
  useData: () => useHoldings("equity-us"),
  valueOf: (row) => row.valueInr,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 8 },

  stats: [
    { label: "Market value", value: (rows) => cash(sum(rows.map((r) => r.valueInr))), sub: (rows) => `${rows.length} positions` },
    {
      label: "In USD",
      value: (rows) => (rows.length ? cash(sum(rows.map((r) => r.valueNative), "USD")) : text("—")),
      sub: () => "Native currency",
    },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Unrealised",
      value: (rows) => delta(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested)))),
      sub: (rows) =>
        formatPercent(percentOf(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested))), sum(rows.map((r) => r.invested)))),
    },
    { label: "Day change", value: (rows) => delta(sum(rows.map((r) => r.dayChange))) },
  ],

  spreads: [{ title: "Position sizes in USD", subtitle: "Native currency, before conversion", groupBy: (row) => row.instrument.ticker ?? row.instrument.name, weightOf: (row) => row.valueInr }],

  columns: [
    {
      key: "instrument",
      header: "Instrument",
      cell: (row) => instrument(row.instrument.name, { ticker: row.instrument.ticker, source: row.price.source, asOf: row.price.asOf }),
      sortValue: (row) => row.instrument.name,
    },
    { key: "isin", header: "ISIN", cell: (row) => isin(row.instrument.isin, row.instrument.isinStatus) },
    // Fractional shares are ordinary in US brokerage, so this column shows the
    // full eight places rather than rounding a real holding to nothing.
    { key: "quantity", header: "Qty", align: "right", cell: (row) => qty(row.quantity, 8), sortValue: (row) => Number(row.quantity.units) },
    { key: "avgCost", header: "Cost $", align: "right", cell: (row) => cash(row.averageCost, { blurable: false }), sortValue: (row) => Number(row.averageCost.minor) },
    { key: "price", header: "Price $", align: "right", cell: (row) => cash(row.price.value, { blurable: false }), sortValue: (row) => Number(row.price.value.minor) },
    { key: "value", header: "Value ₹", align: "right", cell: (row) => cashNative(row.valueInr, row.valueNative), sortValue: (row) => Number(row.valueInr.minor) },
    { key: "pnl", header: "P&L", align: "right", cell: (row) => delta(row.unrealised, row.unrealisedPct), sortValue: (row) => Number(row.unrealised.minor) },
    { key: "dayChange", header: "Day", align: "right", cell: (row) => delta(row.dayChange, row.dayChangePct), sortValue: (row) => Number(row.dayChange.minor), secondary: true },
  ],

  observations: [
    () => ({
      badge: "Schedule FA",
      headline: "These holdings are disclosable on the calendar year",
      detail:
        "Foreign assets are reported in Schedule FA for the calendar year, not the financial year, and the requirement is not value-gated. Holding any of them means ITR-2 rather than ITR-1.",
      tone: "attention",
    }),
    (rows) => {
      const etfs = rows.filter((r) => (r.instrument.name ?? "").toLowerCase().includes("etf"));
      if (etfs.length === 0) return null;
      return {
        badge: "Overlap",
        headline: `An S&P 500 ETF sits alongside its own largest constituents`,
        detail: `${formatMoney(sum(etfs.map((r) => r.valueInr)))} is in index exposure that already contains the individual names held beside it. The effective concentration is higher than the position list suggests.`,
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      return {
        badge: "Withholding",
        headline: "US dividends are withheld at 25% before they reach you",
        detail:
          "The India–US treaty rate is 25% for dividends. The credit is claimable, but only if Form 67 is filed before the return — file it late and the credit is forfeited entirely.",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const total = sum(rows.map((r) => r.valueInr));
      return {
        badge: "LRS",
        headline: `${formatMoney(total)} remitted under the Liberalised Remittance Scheme`,
        detail:
          "The LRS cap is USD 250,000 per financial year per person. Remittances above ₹10,00,000 in a year attract TCS at 20%, which is creditable against your tax liability.",
      };
    },
  ],

  empty: {
    headline: "No US positions",
    detail:
      "Add holdings from Vested, INDmoney or a direct DriveWealth account. Prices come in USD and convert at a dated FX rate, never a hand-typed one.",
    actionLabel: "Add a US position",
  },

  notes: {
    title: "Foreign holdings",
    notes: [
      { heading: "INR is computed, not typed", body: "The rupee figure is the native price times a dated FX rate. The rate that produced it is on the freshness bar." },
      { heading: "Two calendars at once", body: "Income sits in the Apr–Mar financial year; Schedule FA reports the same assets on the calendar year." },
      { heading: "Fractional shares are real", body: "US brokers issue fractions, so quantities carry eight decimal places rather than rounding to whole shares." },
    ],
  },
});
