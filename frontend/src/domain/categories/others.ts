import { useOtherAssets, type OtherAsset } from "@/api/queries/instruments";
import { percentOf, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { relativeTime } from "../freshness";
import { badge, cash, date, stack, text } from "./cells";
import { defineCategory } from "./types";

export const others = defineCategory<OtherAsset>({
  key: "others",
  title: "Others",
  subtitle: "Everything with a value but no category of its own",
  group: "investable",
  accent: "cat-other",
  useData: useOtherAssets,
  valueOf: (row) => row.value,
  allocation: { targeted: true, targetPct: 4 },

  stats: [
    { label: "Total value", value: (rows) => cash(sum(rows.map((r) => r.value))), sub: (rows) => `${rows.length} items` },
    {
      label: "Largest",
      value: (rows) => (rows.length ? cash(rows.reduce((a, b) => (a.value.minor > b.value.minor ? a : b)).value) : text("—")),
      sub: (rows) => (rows.length ? rows.reduce((a, b) => (a.value.minor > b.value.minor ? a : b)).item : "—"),
    },
    {
      label: "Oldest figure",
      value: (rows) =>
        rows.length ? text(relativeTime(rows.reduce((a, b) => (a.lastUpdated < b.lastUpdated ? a : b)).lastUpdated)) : text("—"),
      sub: () => "All hand-entered",
    },
  ],

  spreads: [{ title: "By type", groupBy: (row) => row.type, weightOf: (row) => row.value }],

  columns: [
    { key: "item", header: "Item", cell: (row) => stack(text(row.item, { strong: true }), row.note), sortValue: (row) => row.item },
    { key: "type", header: "Type", cell: (row) => badge(row.type, "secondary"), sortValue: (row) => row.type },
    { key: "updated", header: "Updated", align: "right", cell: (row) => date(row.lastUpdated, true), sortValue: (row) => row.lastUpdated },
    { key: "value", header: "Value", align: "right", cell: (row) => cash(row.value), sortValue: (row) => Number(row.value.minor) },
  ],

  observations: [
    (rows) => {
      if (rows.length === 0) return null;
      const epf = rows.find((r) => r.item.toLowerCase().includes("epf"));
      if (!epf) return null;
      return {
        badge: "EPF",
        headline: `${formatMoney(epf.value)} sits in a retirement balance nothing else tracks`,
        detail: `Last updated ${relativeTime(epf.lastUpdated)}. The EPFO passbook is the only source, and it lags the actual balance by a quarter or more.`,
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const total = sum(rows.map((r) => r.value));
      const top = rows.reduce((a, b) => (a.value.minor > b.value.minor ? a : b));
      return {
        badge: "Composition",
        headline: `${formatPercent(percentOf(top.value, total), 0)} of this category is one item`,
        detail: `"Others" is a holding pen. When one item dominates it, that item usually deserves a category of its own — which here is one config file and a registry line.`,
      };
    },
    (rows) => {
      const stale = rows.filter((r) => Date.now() - new Date(r.lastUpdated).getTime() > 90 * 86_400_000);
      if (stale.length === 0) return null;
      return {
        badge: "Stale",
        headline: `${stale.length} ${stale.length === 1 ? "figure is" : "figures are"} more than 90 days old`,
        detail: `${stale.map((r) => r.item).join(", ")}. Nothing refreshes these automatically, so the value is exactly as current as the day it was typed.`,
        tone: "attention",
      };
    },
  ],

  empty: {
    headline: "Nothing recorded here yet",
    detail:
      "This category has a target weight but no funding. Candidates worth recording: an EPF balance, vested but unsold RSUs, a loan you have made to someone, or a deposit held with a landlord.",
    actionLabel: "Add an item",
  },

  notes: {
    title: "What belongs here",
    notes: [
      { heading: "A holding pen, not a dustbin", body: "Anything that stays here long enough to matter should graduate to its own category — that is a config file, not a page." },
      { heading: "Everything is hand-entered", body: "No provider values these, so each carries its own last-updated date rather than a freshness mark that implies a feed." },
      { heading: "Still inside the targets", body: "Unlike vehicles and jewellery, these are investable and do count towards the allocation denominator." },
    ],
  },
});
