import { usePhysicalAssets, type PhysicalAsset } from "@/api/queries/instruments";
import { sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { cash, date, delta, stack, text } from "./cells";
import { defineCategory } from "./types";

export const jewellery = defineCategory<PhysicalAsset>({
  key: "jewellery",
  title: "Jewellery",
  subtitle: "Weight times spot, less making charges",
  group: "physical",
  accent: "cat-bonds",
  useData: () => usePhysicalAssets("jewellery"),
  valueOf: (row) => row.valueNow,
  investedOf: (row) => row.paid,

  /** Held for reasons other than return; excluded from the targets. */
  allocation: {
    targeted: false,
    reason: "Held for reasons other than return — outside the allocation targets",
  },

  stats: [
    { label: "Value now", value: (rows) => cash(sum(rows.map((r) => r.valueNow))), sub: (rows) => `${rows.length} items` },
    { label: "Paid", value: (rows) => cash(sum(rows.map((r) => r.paid))) },
    {
      label: "Change",
      value: (rows) => delta(sum(rows.map((r) => r.change))),
      sub: (rows) => {
        const paid = sum(rows.map((r) => r.paid));
        return formatPercent((Number(sum(rows.map((r) => r.change)).minor) / Number(paid.minor)) * 100);
      },
    },
    {
      label: "Gold weight",
      value: (rows) => text(`${rows.reduce((acc, r) => acc + (r.weightGrams ?? 0), 0)} g`),
      sub: () => "Across all pieces",
    },
  ],

  spreads: [],

  columns: [
    { key: "item", header: "Item", cell: (row) => stack(text(row.item, { strong: true }), row.method), sortValue: (row) => row.item },
    { key: "acquired", header: "Acquired", align: "right", cell: (row) => date(row.acquired), sortValue: (row) => row.acquired },
    { key: "weight", header: "Weight", align: "right", cell: (row) => (row.weightGrams ? text(`${row.weightGrams} g`) : text("")), sortValue: (row) => row.weightGrams ?? 0 },
    { key: "method", header: "Method", cell: (row) => text(row.method, { muted: true }) },
    { key: "paid", header: "Paid", align: "right", cell: (row) => cash(row.paid), sortValue: (row) => Number(row.paid.minor) },
    { key: "valueNow", header: "Value now", align: "right", cell: (row) => cash(row.valueNow), sortValue: (row) => Number(row.valueNow.minor) },
    { key: "change", header: "Change", align: "right", cell: (row) => delta(row.change, row.changePct), sortValue: (row) => Number(row.change.minor) },
  ],

  observations: [
    (rows) => {
      const unrevalued = rows.filter((r) => r.changePct === 0);
      if (unrevalued.length === 0) return null;
      return {
        badge: "Unrevalued",
        headline: `${unrevalued.length} ${unrevalued.length === 1 ? "piece is" : "pieces are"} still carried at the invoice price`,
        detail: `${unrevalued.map((r) => r.item).join(", ")}. Stones and craftsmanship have no spot price, so these are held at cost rather than guessed at.`,
      };
    },
    (rows) => {
      const gold = rows.filter((r) => r.weightGrams && r.changePct !== 0);
      if (gold.length === 0) return null;
      const paid = sum(gold.map((r) => r.paid));
      const now = sum(gold.map((r) => r.valueNow));
      return {
        badge: "Gold",
        headline: `Gold pieces are up ${formatPercent((Number(sum(gold.map((r) => r.change)).minor) / Number(paid.minor)) * 100, 0)} on cost`,
        detail: `${formatMoney(now)} at current spot against ${formatMoney(paid)} paid. Making charges are sunk on the way in and are not recoverable on the way out.`,
      };
    },
    () => ({
      badge: "Realisable",
      headline: "The realisable value is below the figure shown",
      detail:
        "A jeweller buying back typically pays for the metal at a discount to spot and nothing for the making. Treat this valuation as an upper bound.",
    }),
    () => ({
      badge: "SGB comparison",
      headline: "Sovereign gold bonds hold gold without the making charge",
      detail:
        "The bonds sleeve holds gold exposure that pays 2.5% a year and costs nothing to fabricate. Jewellery is worn; SGBs are an investment. They are not substitutes.",
    }),
  ],

  empty: {
    headline: "No jewellery recorded",
    detail:
      "Record weight, purity and what was paid. Gold pieces are then valued at spot; anything with stones stays at its invoice price until you revalue it by hand.",
    actionLabel: "Add an item",
  },

  notes: {
    title: "Valuation method",
    notes: [
      { heading: "Weight times spot", body: "Gold is valued at weight times the current spot price for its purity, less an allowance for making charges." },
      { heading: "Stones are held at cost", body: "Diamonds and coloured stones have no reference price, so they stay at their invoice value rather than being revalued." },
      { heading: "Outside the targets", body: "Held for reasons that are not financial, so it does not enter the allocation denominator." },
    ],
  },
});
