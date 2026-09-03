import { useHoldings } from "@/api/queries/holdings";
import type { Holding } from "@/domain/instrument";
import { percentOf, subtract, sum } from "@/money/Money";
import { formatMoney } from "@/money/format";
import { relativeTime } from "../freshness";
import { badge, cash, cashNative, delta, freshness, instrument, isin, qty, text } from "./cells";
import { defineCategory } from "./types";

export const equityDubai = defineCategory<Holding>({
  key: "equity-dubai",
  title: "Dubai stocks",
  subtitle: "DFM and ADX — no usable free feed, so these are hand-entered",
  group: "investable",
  accent: "cat-equity-ae",
  useData: () => useHoldings("equity-dubai"),
  valueOf: (row) => row.valueInr,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 2 },

  stats: [
    { label: "Market value", value: (rows) => cash(sum(rows.map((r) => r.valueInr))), sub: (rows) => `${rows.length} positions` },
    { label: "In dirhams", value: (rows) => (rows.length ? cash(sum(rows.map((r) => r.valueNative), "AED")) : text("—")) },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Last updated",
      value: (rows) => (rows.length ? text(relativeTime(rows[0].price.asOf)) : text("—")),
      sub: () => "Typed in by hand",
    },
  ],

  spreads: [],

  columns: [
    {
      key: "instrument",
      header: "Instrument",
      cell: (row) => instrument(row.instrument.name, { ticker: row.instrument.ticker }),
      sortValue: (row) => row.instrument.name,
    },
    { key: "isin", header: "ISIN", cell: (row) => isin(row.instrument.isin, row.instrument.isinStatus) },
    { key: "exchange", header: "Exchange", cell: (row) => badge(row.instrument.exchange ?? "—", "secondary"), sortValue: (row) => row.instrument.exchange ?? "" },
    { key: "quantity", header: "Qty", align: "right", cell: (row) => qty(row.quantity, 0), sortValue: (row) => Number(row.quantity.units) },
    { key: "avgCost", header: "Cost dh", align: "right", cell: (row) => cash(row.averageCost, { blurable: false }), sortValue: (row) => Number(row.averageCost.minor) },
    { key: "price", header: "Price dh", align: "right", cell: (row) => cash(row.price.value, { blurable: false }), sortValue: (row) => Number(row.price.value.minor) },
    { key: "freshness", header: "As of", cell: (row) => freshness(row.price.source, row.price.asOf) },
    { key: "value", header: "Value ₹", align: "right", cell: (row) => cashNative(row.valueInr, row.valueNative), sortValue: (row) => Number(row.valueInr.minor) },
    { key: "pnl", header: "P&L", align: "right", cell: (row) => delta(row.unrealised, row.unrealisedPct), sortValue: (row) => Number(row.unrealised.minor) },
  ],

  observations: [
    (rows) => {
      if (rows.length === 0) return null;
      const age = relativeTime(rows[0].price.asOf);
      return {
        badge: "Manual",
        headline: `Prices here were last touched ${age}`,
        detail:
          "There is no free DFM or ADX feed worth relying on, so these prices are typed in. The square freshness mark exists precisely so they never look live.",
        tone: "attention",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const cost = sum(rows.map((r) => r.invested));
      const value = sum(rows.map((r) => r.valueInr));
      return {
        badge: "Position",
        headline: `${formatMoney(value)} against ${formatMoney(cost)} invested`,
        detail: `${percentOf(subtract(value, cost), cost).toFixed(1)}% on cost, at the last hand-entered price and the dated dirham rate. Both inputs are older than the figure implies.`,
      };
    },
    () => ({
      badge: "Schedule FA",
      headline: "Dirham holdings are disclosable too",
      detail:
        "Schedule FA covers foreign assets wherever they are held, on the calendar year, regardless of value. The UAE having no capital gains tax does not remove the Indian disclosure.",
    }),
  ],

  empty: {
    headline: "No Dubai positions",
    detail:
      "Add holdings from a DFM or ADX broker. There is no automatic price source for these, so each one carries a hand-entered price and shows how long since you last updated it.",
    actionLabel: "Add a position",
  },

  notes: {
    title: "Why these are different",
    notes: [
      { heading: "No feed", body: "Neither exchange offers a free quote API worth depending on, so the price is whatever you last entered." },
      { heading: "A nudge, not a number", body: "When a hand-entered price gets old, the UI says how long it has been rather than quietly continuing to show it." },
      { heading: "Two conversions deep", body: "The rupee figure depends on a hand-typed dirham price and a dated FX rate. Neither is live." },
    ],
  },
});
