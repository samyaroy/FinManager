import { usePhysicalAssets, type PhysicalAsset } from "@/api/queries/instruments";
import { sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { cash, date, delta, stack, text } from "./cells";
import { defineCategory } from "./types";

function ageInYears(acquired: string): number {
  return (Date.now() - new Date(acquired).getTime()) / (365.25 * 86_400_000);
}

/**
 * The IRDAI depreciation slab for own-damage cover. Reused as the band chart on
 * the Assets page, with each vehicle marked in its current band.
 */
export const IRDAI_SLABS = [
  { label: "Up to 6 months", maxYears: 0.5, depreciationPct: 5 },
  { label: "6 months – 1 year", maxYears: 1, depreciationPct: 15 },
  { label: "1 – 2 years", maxYears: 2, depreciationPct: 20 },
  { label: "2 – 3 years", maxYears: 3, depreciationPct: 30 },
  { label: "3 – 4 years", maxYears: 4, depreciationPct: 40 },
  { label: "4 – 5 years", maxYears: 5, depreciationPct: 50 },
  { label: "Over 5 years", maxYears: Number.POSITIVE_INFINITY, depreciationPct: 50 },
] as const;

export function slabFor(acquired: string) {
  const years = ageInYears(acquired);
  return IRDAI_SLABS.find((slab) => years <= slab.maxYears) ?? IRDAI_SLABS[IRDAI_SLABS.length - 1];
}

export const vehicles = defineCategory<PhysicalAsset>({
  key: "vehicles",
  title: "Vehicles",
  subtitle: "Valued at the last renewal's IDV",
  group: "physical",
  accent: "cat-vehicle",
  useData: () => usePhysicalAssets("vehicle"),
  valueOf: (row) => row.valueNow,
  investedOf: (row) => row.paid,

  /**
   * Deliberately outside the allocation targets. A depreciating asset in the
   * rebalancing denominator distorts every other sleeve (PRODUCT.md §2), and the
   * type makes it unrepresentable rather than relying on a filter.
   */
  allocation: {
    targeted: false,
    reason: "Depreciating — excluded from the allocation denominator",
  },

  stats: [
    { label: "Value now", value: (rows) => cash(sum(rows.map((r) => r.valueNow))), sub: (rows) => `${rows.length} vehicles` },
    { label: "Paid", value: (rows) => cash(sum(rows.map((r) => r.paid))) },
    {
      label: "Depreciation",
      value: (rows) => delta(sum(rows.map((r) => r.change))),
      sub: (rows) => {
        const paid = sum(rows.map((r) => r.paid));
        const change = sum(rows.map((r) => r.change));
        return formatPercent((Number(change.minor) / Number(paid.minor)) * 100);
      },
    },
    {
      label: "Oldest",
      value: (rows) => (rows.length ? text(`${Math.max(...rows.map((r) => ageInYears(r.acquired))).toFixed(1)} yrs`) : text("—")),
      sub: () => "Slab runs out at five",
    },
  ],

  spreads: [],

  columns: [
    { key: "item", header: "Vehicle", cell: (row) => stack(text(row.item, { strong: true }), row.method), sortValue: (row) => row.item },
    { key: "registration", header: "Registration", cell: (row) => text(row.registration ?? "", { muted: true }), sortValue: (row) => row.registration ?? "" },
    { key: "acquired", header: "Acquired", align: "right", cell: (row) => date(row.acquired), sortValue: (row) => row.acquired },
    { key: "age", header: "Age", align: "right", cell: (row) => text(`${ageInYears(row.acquired).toFixed(1)} yrs`), sortValue: (row) => -new Date(row.acquired).getTime() },
    { key: "method", header: "Method", cell: (row) => text(row.method, { muted: true }), secondary: true },
    { key: "paid", header: "Paid", align: "right", cell: (row) => cash(row.paid), sortValue: (row) => Number(row.paid.minor) },
    { key: "valueNow", header: "Value now", align: "right", cell: (row) => cash(row.valueNow), sortValue: (row) => Number(row.valueNow.minor) },
    { key: "change", header: "Change", align: "right", cell: (row) => delta(row.change, row.changePct), sortValue: (row) => Number(row.change.minor) },
  ],

  observations: [
    (rows) => {
      const past = rows.filter((r) => ageInYears(r.acquired) > 5);
      if (past.length === 0) return null;
      return {
        badge: "Off the slab",
        headline: `${past.length} ${past.length === 1 ? "vehicle is" : "vehicles are"} past the five-year slab`,
        detail: `${past.map((r) => r.item).join(", ")}. Beyond five years the IRDAI table stops and the IDV becomes a negotiation with the insurer rather than a formula.`,
        tone: "attention",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const worst = rows.reduce((a, b) => (a.changePct < b.changePct ? a : b));
      return {
        badge: "Depreciation",
        headline: `${worst.item} has lost ${formatPercent(Math.abs(worst.changePct), 0)} of what it cost`,
        detail: `${formatMoney(worst.paid)} down to ${formatMoney(worst.valueNow)} in ${ageInYears(worst.acquired).toFixed(1)} years. This is the expected shape of the asset, not a problem to fix.`,
      };
    },
    () => ({
      badge: "Free valuation",
      headline: "The insurance renewal is an annual valuation you already pay for",
      detail:
        "The IDV quoted at renewal is the insurer's own view of what the vehicle is worth. Recording it once a year keeps this figure honest with no extra work.",
    }),
  ],

  empty: {
    headline: "No vehicles recorded",
    detail:
      "Add a vehicle to track its depreciation band, its insurance renewal and the dates — PUC, servicing, registration — that expire before the vehicle does.",
    actionLabel: "Add a vehicle",
  },

  notes: {
    title: "How these get valued",
    notes: [
      { heading: "The IDV is a free annual valuation", body: "Every renewal quotes an insured declared value. It is the closest thing to a market price a private vehicle has." },
      { heading: "The slab runs out at five years", body: "The IRDAI depreciation table stops at five years. After that the IDV is agreed with the insurer rather than derived." },
      { heading: "Registration expires before the vehicle does", body: "Initial registration is fifteen years, then five-year renewals. The certificate can lapse while the vehicle is still perfectly usable." },
      { heading: "Outside the targets", body: "A car in the rebalancing denominator distorts every other sleeve, so it is excluded — and this panel says so rather than leaving a blank." },
    ],
  },
});
