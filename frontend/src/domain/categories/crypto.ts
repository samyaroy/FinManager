import { useHoldings } from "@/api/queries/holdings";
import type { Holding } from "@/domain/instrument";
import { percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { badge, cash, delta, freshness, instrument, qty, text } from "./cells";
import { defineCategory } from "./types";

export const crypto = defineCategory<Holding>({
  key: "crypto",
  title: "Crypto",
  subtitle: "The only genuinely live feed in the app",
  group: "investable",
  accent: "cat-crypto",
  useData: () => useHoldings("crypto"),
  valueOf: (row) => row.valueInr,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 4 },

  stats: [
    { label: "Market value", value: (rows) => cash(sum(rows.map((r) => r.valueInr))), sub: (rows) => `${rows.length} tokens` },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Unrealised",
      value: (rows) => delta(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested)))),
      sub: (rows) =>
        formatPercent(percentOf(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested))), sum(rows.map((r) => r.invested)))),
    },
    { label: "Day change", value: (rows) => delta(sum(rows.map((r) => r.dayChange))), sub: () => "Live" },
    { label: "Platforms", value: (rows) => text(String(new Set(rows.map((r) => r.broker)).size)) },
  ],

  spreads: [],

  columns: [
    {
      key: "instrument",
      header: "Token",
      cell: (row) => instrument(row.instrument.name, { ticker: row.instrument.ticker, source: row.price.source, asOf: row.price.asOf }),
      sortValue: (row) => row.instrument.name,
    },
    // No ISIN exists for a token, so the app carries a synthetic identifier
    // rather than leaving the column blank and implying one is missing.
    { key: "identifier", header: "Identifier", cell: (row) => badge(`CX:${row.instrument.ticker}`, "secondary") },
    { key: "platform", header: "Platform", cell: (row) => text(row.broker), sortValue: (row) => row.broker },
    { key: "quantity", header: "Qty", align: "right", cell: (row) => qty(row.quantity, 8), sortValue: (row) => Number(row.quantity.units) },
    { key: "avgCost", header: "Avg cost", align: "right", cell: (row) => cash(row.averageCost, { blurable: false }), sortValue: (row) => Number(row.averageCost.minor) },
    { key: "price", header: "Price", align: "right", cell: (row) => cash(row.price.value, { blurable: false }), sortValue: (row) => Number(row.price.value.minor) },
    { key: "freshness", header: "As of", cell: (row) => freshness(row.price.source, row.price.asOf) },
    { key: "value", header: "Value", align: "right", cell: (row) => cash(row.valueInr), sortValue: (row) => Number(row.valueInr.minor) },
    { key: "pnl", header: "P&L", align: "right", cell: (row) => delta(row.unrealised, row.unrealisedPct), sortValue: (row) => Number(row.unrealised.minor) },
  ],

  observations: [
    () => ({
      badge: "Tax",
      headline: "Gains are taxed at a flat 30% with no set-off",
      detail:
        "Virtual digital assets under section 115BBH are taxed at 30% regardless of holding period. Losses cannot be set off against any other head, or even against gains on another token.",
      tone: "attention",
    }),
    () => ({
      badge: "TDS",
      headline: "1% TDS applies on every transfer",
      detail:
        "Section 194S deducts 1% on the transfer of a virtual digital asset above the threshold. Indian exchanges deduct it at source; it shows up in Form 26AS.",
    }),
    (rows) => {
      if (rows.length === 0) return null;
      const top = rows.reduce((a, b) => (a.valueInr.minor > b.valueInr.minor ? a : b));
      const share = percentOf(top.valueInr, sum(rows.map((r) => r.valueInr)));
      return {
        badge: "Concentration",
        headline: `${top.instrument.ticker} is ${formatPercent(share, 0)} of the sleeve`,
        detail: `${formatMoney(top.valueInr)} of ${formatMoney(sum(rows.map((r) => r.valueInr)))}. This is the smallest target weight in the portfolio and the most volatile thing in it.`,
      };
    },
    (rows) => {
      const custodial = rows.filter((r) => r.broker !== "Self-custody");
      if (custodial.length === 0) return null;
      return {
        badge: "Custody",
        headline: `All ${custodial.length} positions are held on an exchange`,
        detail:
          "Custodial balances depend on the exchange remaining solvent and accessible. That is a different risk from the price risk this table shows.",
      };
    },
  ],

  empty: {
    headline: "No crypto holdings",
    detail:
      "Add a token and the platform it sits on. Prices update every sixty seconds — this is the one source in the app that is genuinely live.",
    actionLabel: "Add a token",
  },

  notes: {
    title: "The live feed",
    notes: [
      { heading: "Genuinely live", body: "CoinGecko polls every sixty seconds and the market never closes, so the pulsing mark here means what it says." },
      { heading: "Eight decimal places", body: "A meaningful holding can be a fraction of a token, so quantities carry all eight places rather than rounding to zero." },
      { heading: "No ISIN, by design", body: "Tokens have no ISO 6166 identifier. The synthetic CX: code is the app's own, and the ISIN column is marked not-applicable rather than missing." },
    ],
  },
});
