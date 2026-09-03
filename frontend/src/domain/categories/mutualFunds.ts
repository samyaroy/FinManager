import { useMutualFunds, type MutualFund } from "@/api/queries/instruments";
import { percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { badge, cash, delta, freshness, qty, stack, text } from "./cells";
import { defineCategory } from "./types";

export const mutualFunds = defineCategory<MutualFund>({
  key: "mutual-funds",
  title: "Mutual funds",
  subtitle: "Held at the registrar, valued on end-of-day NAV",
  group: "investable",
  accent: "cat-mf",
  useData: useMutualFunds,
  valueOf: (row) => row.current,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 28 },

  stats: [
    { label: "Current value", value: (rows) => cash(sum(rows.map((r) => r.current))), sub: (rows) => `${rows.length} schemes` },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Unrealised",
      value: (rows) => delta(subtract(sum(rows.map((r) => r.current)), sum(rows.map((r) => r.invested)))),
      sub: (rows) =>
        formatPercent(percentOf(subtract(sum(rows.map((r) => r.current)), sum(rows.map((r) => r.invested))), sum(rows.map((r) => r.invested)))),
    },
    {
      label: "Weighted XIRR",
      value: (rows) => {
        const total = rows.reduce((acc, r) => acc + Number(r.current.minor), 0);
        if (total === 0) return text("—");
        const weighted = rows.reduce((acc, r) => acc + (r.xirrPct ?? 0) * Number(r.current.minor), 0) / total;
        return text(`${weighted.toFixed(1)}%`);
      },
      sub: () => "Server-computed, value-weighted",
    },
    { label: "Fund houses", value: (rows) => text(String(new Set(rows.map((r) => r.fundHouse)).size)) },
  ],

  spreads: [{ title: "By scheme category", groupBy: (row) => row.category, weightOf: (row) => row.current }],

  columns: [
    {
      key: "scheme",
      header: "Scheme",
      cell: (row) => stack(text(row.scheme, { strong: true }), `${row.fundHouse} · folio ${row.folio}`),
      sortValue: (row) => row.scheme,
    },
    { key: "fundHouse", header: "Fund house", cell: (row) => text(row.fundHouse), sortValue: (row) => row.fundHouse, secondary: true },
    { key: "category", header: "Category", cell: (row) => badge(row.category, "secondary"), sortValue: (row) => row.category },
    { key: "folio", header: "Folio", cell: (row) => text(row.folio, { muted: true }), secondary: true },
    { key: "units", header: "Units", align: "right", cell: (row) => qty(row.units, 3), sortValue: (row) => Number(row.units.units), secondary: true },
    { key: "nav", header: "NAV", align: "right", cell: (row) => cash(row.nav.value, { blurable: false }), sortValue: (row) => Number(row.nav.value.minor) },
    { key: "freshness", header: "As of", cell: (row) => freshness(row.nav.source, row.nav.asOf) },
    { key: "invested", header: "Invested", align: "right", cell: (row) => cash(row.invested), sortValue: (row) => Number(row.invested.minor) },
    { key: "current", header: "Current", align: "right", cell: (row) => cash(row.current), sortValue: (row) => Number(row.current.minor) },
    { key: "gain", header: "Gain", align: "right", cell: (row) => delta(row.gain, row.gainPct), sortValue: (row) => Number(row.gain.minor) },
  ],

  observations: [
    (rows) => {
      const index = rows.filter((r) => r.category === "Index");
      if (index.length < 2) return null;
      return {
        badge: "Overlap",
        headline: `${index.length} index funds tracking nearly identical indices`,
        detail: `${index.map((r) => r.fundHouse).join(" and ")} hold ${formatMoney(sum(index.map((r) => r.current)))} between them. Two Nifty 50 trackers differ by expense ratio and tracking error, not by exposure.`,
        tone: "attention",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const top = rows.reduce((a, b) => (a.current.minor > b.current.minor ? a : b));
      const share = percentOf(top.current, sum(rows.map((r) => r.current)));
      return {
        badge: "Largest",
        headline: `${top.scheme.split("—")[0].trim()} is ${formatPercent(share, 0)} of the sleeve`,
        detail: `${formatMoney(top.current)} at a ${formatPercent(top.gainPct)} gain. A flexi-cap and an index fund can hold much the same top ten.`,
      };
    },
    (rows) => {
      const liquid = rows.filter((r) => r.category === "Liquid");
      if (liquid.length === 0) return null;
      return {
        badge: "Liquid",
        headline: `${formatMoney(sum(liquid.map((r) => r.current)))} is in liquid funds`,
        detail: `A liquid fund is a mutual fund by legal form but behaves like cash. It sits in this sleeve's allocation while doing an emergency fund's job.`,
      };
    },
    (rows) => {
      const laggards = rows.filter((r) => (r.xirrPct ?? 0) < 10);
      if (laggards.length === 0) return null;
      return {
        badge: "Return",
        headline: `${laggards.length} ${laggards.length === 1 ? "scheme is" : "schemes are"} below 10% XIRR`,
        detail: `${laggards.map((r) => r.fundHouse).join(", ")}. Exit load and short-term capital gains at 20% both argue against reacting to a single year.`,
      };
    },
  ],

  empty: {
    headline: "No funds recorded",
    detail:
      "Import a CAS statement to pull every folio across both registrars at once, or add a scheme by hand.",
    actionLabel: "Import a CAS",
  },

  notes: {
    title: "How these are valued",
    notes: [
      {
        heading: "NAV publishes once a day",
        body: "AMFI releases NAVs around 21:05 IST. An end-of-day figure is not stale — it is the only price a fund has.",
      },
      {
        heading: "Units, not price, are the record",
        body: "Value is units times NAV. A dividend reinvestment changes the unit count, which is why the ledger holds units rather than an amount.",
      },
      {
        heading: "Held at the registrar",
        body: "Folio-held funds sit with CAMS or KFintech, not in a demat account, so they carry no depository reference.",
      },
    ],
  },
});
