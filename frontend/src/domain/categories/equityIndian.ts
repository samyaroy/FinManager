import { useHoldings } from "@/api/queries/holdings";
import type { Holding } from "@/domain/instrument";
import { percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { cash, delta, instrument, isin, qty, text } from "./cells";
import { defineCategory } from "./types";

export const equityIndian = defineCategory<Holding>({
  key: "equity-indian",
  title: "Indian stocks",
  subtitle: "NSE and BSE listed equity, ~15 minutes delayed",
  group: "investable",
  accent: "cat-equity-in",
  useData: () => useHoldings("equity-indian"),
  valueOf: (row) => row.valueInr,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 12 },

  stats: [
    { label: "Market value", value: (rows) => cash(sum(rows.map((r) => r.valueInr))), sub: (rows) => `${rows.length} positions` },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Unrealised",
      value: (rows) => delta(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested)))),
      sub: (rows) =>
        formatPercent(percentOf(subtract(sum(rows.map((r) => r.valueInr)), sum(rows.map((r) => r.invested))), sum(rows.map((r) => r.invested)))),
    },
    { label: "Day change", value: (rows) => delta(sum(rows.map((r) => r.dayChange))), sub: () => "Delayed feed" },
    { label: "Brokers", value: (rows) => text(String(new Set(rows.map((r) => r.broker)).size)) },
  ],

  spreads: [{ title: "Position sizes", subtitle: "Share of the sleeve", groupBy: (row) => row.instrument.name, weightOf: (row) => row.valueInr }],

  columns: [
    {
      key: "instrument",
      header: "Instrument",
      cell: (row) => instrument(row.instrument.name, { ticker: row.instrument.ticker, source: row.price.source, asOf: row.price.asOf }),
      sortValue: (row) => row.instrument.name,
    },
    { key: "isin", header: "ISIN", cell: (row) => isin(row.instrument.isin, row.instrument.isinStatus) },
    { key: "broker", header: "Broker", cell: (row) => text(row.broker), sortValue: (row) => row.broker },
    { key: "quantity", header: "Qty", align: "right", cell: (row) => qty(row.quantity, 0), sortValue: (row) => Number(row.quantity.units) },
    { key: "avgCost", header: "Avg cost", align: "right", cell: (row) => cash(row.averageCost, { dp: 2, blurable: false }), sortValue: (row) => Number(row.averageCost.minor), secondary: true },
    { key: "price", header: "Price", align: "right", cell: (row) => cash(row.price.value, { dp: 2, blurable: false }), sortValue: (row) => Number(row.price.value.minor) },
    { key: "value", header: "Value", align: "right", cell: (row) => cash(row.valueInr), sortValue: (row) => Number(row.valueInr.minor) },
    { key: "pnl", header: "P&L", align: "right", cell: (row) => delta(row.unrealised, row.unrealisedPct), sortValue: (row) => Number(row.unrealised.minor) },
    { key: "dayChange", header: "Day", align: "right", cell: (row) => delta(row.dayChange, row.dayChangePct), sortValue: (row) => Number(row.dayChange.minor) },
  ],

  observations: [
    (rows) => {
      if (rows.length === 0) return null;
      const total = sum(rows.map((r) => r.valueInr));
      const top = rows.reduce((a, b) => (a.valueInr.minor > b.valueInr.minor ? a : b));
      const share = percentOf(top.valueInr, total);
      if (share < 22) return null;
      return {
        badge: "Concentration",
        headline: `${top.instrument.ticker} is ${formatPercent(share, 0)} of the sleeve`,
        detail: `${formatMoney(top.valueInr)} in a single stock. A direct-equity sleeve this size normally spreads across eight to twelve names.`,
        tone: "attention",
      };
    },
    (rows) => {
      const losers = rows.filter((r) => r.unrealisedPct < 0);
      if (losers.length === 0) return null;
      return {
        badge: "Underwater",
        headline: `${losers.length} of ${rows.length} positions are below cost`,
        detail: `${losers.map((r) => r.instrument.ticker).join(", ")} — ${formatMoney(sum(losers.map((r) => r.unrealised)))} unrealised. Long-term gains above ₹1,25,000 a year are taxed at 12.5%, which makes harvesting worth timing.`,
      };
    },
    (rows) => {
      const unresolved = rows.filter((r) => r.instrument.isinStatus === "unresolved");
      if (unresolved.length === 0) return null;
      return {
        badge: "Identifier",
        headline: `${unresolved.length} ${unresolved.length === 1 ? "position has" : "positions have"} an unresolved ISIN`,
        detail: `${unresolved.map((r) => r.instrument.ticker).join(", ")}. The cell offers a resolve action rather than sitting blank, because a blank reads as "none" when it means "not looked up".`,
        tone: "attention",
      };
    },
    (rows) => {
      const brokers = new Set(rows.map((r) => r.broker));
      if (brokers.size < 2) return null;
      return {
        badge: "Custody",
        headline: `Positions are split across ${brokers.size} brokers`,
        detail: `${[...brokers].join(" and ")}. Where the same stock is held at both, the blended average cost is on the Brokers page — that is the figure a spreadsheet cannot produce.`,
      };
    },
  ],

  empty: {
    headline: "No Indian equity positions",
    detail: "Import a broker contract-note CSV or add a position by hand. Cost basis is derived from the transactions, never typed in directly.",
    actionLabel: "Import from a broker",
  },

  notes: {
    title: "About these prices",
    notes: [
      { heading: "Roughly fifteen minutes behind", body: "Free NSE feeds are delayed. Every price carries its age, so nothing here should be mistaken for a live quote." },
      { heading: "Polling respects market hours", body: "Quotes refresh every 60 seconds while the exchange is open and stop outside it, including on the holiday calendar." },
      { heading: "Cost basis is derived", body: "Average cost comes from the transaction ledger. Editing it directly is the spreadsheet habit this app exists to remove." },
    ],
  },
});
