import { useCreditCards, type CreditCard } from "@/api/queries/instruments";
import { negate, percentOf, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { badge, cash, date, stack, text, weight } from "./cells";
import { defineCategory } from "./types";

/** Above this, utilisation starts showing on the credit report. */
const UTILISATION_WARNING = 30;

export const creditCards = defineCategory<CreditCard>({
  key: "credit-cards",
  title: "Credit cards",
  subtitle: "Limits, utilisation and what is currently owed",
  group: "liability",
  accent: "cat-liability",
  useData: useCreditCards,
  /** A liability reduces net worth, so its contribution is negative. */
  valueOf: (row) => negate(row.utilised),
  allocation: { targeted: false, reason: "A liability, not an allocation sleeve" },

  stats: [
    { label: "Owed", value: (rows) => cash(sum(rows.map((r) => r.utilised))), sub: (rows) => `across ${rows.length} cards` },
    { label: "Total limit", value: (rows) => cash(sum(rows.map((r) => r.limit))) },
    { label: "Available", value: (rows) => cash(sum(rows.map((r) => r.available))) },
    {
      label: "Overall utilisation",
      value: (rows) => weight(percentOf(sum(rows.map((r) => r.utilised)), sum(rows.map((r) => r.limit)))),
      sub: () => `${UTILISATION_WARNING}% is the reporting threshold`,
    },
    {
      label: "Next due",
      value: (rows) => (rows.length ? date(rows.reduce((a, b) => (a.dueDate < b.dueDate ? a : b)).dueDate) : text("—")),
    },
  ],

  spreads: [{ title: "Limit used vs available", groupBy: (row) => row.card, weightOf: (row) => row.utilised }],

  columns: [
    { key: "card", header: "Card", cell: (row) => stack(text(row.card, { strong: true }), `•••• ${row.last4}`), sortValue: (row) => row.card },
    { key: "variant", header: "Variant", cell: (row) => text(row.variant, { muted: true }), sortValue: (row) => row.variant, secondary: true },
    { key: "status", header: "Status", cell: (row) => badge(row.status === "active" ? "Active" : "Blocked", row.status === "active" ? "secondary" : "loss"), sortValue: (row) => row.status },
    { key: "limit", header: "Limit", align: "right", cell: (row) => cash(row.limit), sortValue: (row) => Number(row.limit.minor) },
    { key: "utilised", header: "Utilised", align: "right", cell: (row) => cash(row.utilised), sortValue: (row) => Number(row.utilised.minor) },
    { key: "available", header: "Available", align: "right", cell: (row) => cash(row.available), sortValue: (row) => Number(row.available.minor) },
    { key: "utilisation", header: "Utilisation", align: "right", cell: (row) => weight(row.utilisationPct, true), sortValue: (row) => row.utilisationPct },
    { key: "due", header: "Due", align: "right", cell: (row) => date(row.dueDate, true), sortValue: (row) => row.dueDate },
  ],

  observations: [
    (rows) => {
      const high = rows.filter((r) => r.utilisationPct > UTILISATION_WARNING);
      if (high.length === 0) return null;
      return {
        badge: "Utilisation",
        headline: `${high.length} ${high.length === 1 ? "card is" : "cards are"} above ${UTILISATION_WARNING}% utilisation`,
        detail: `${high.map((r) => `${r.card} at ${formatPercent(r.utilisationPct)}`).join(", ")}. Bureaus read per-card utilisation as well as the overall figure, so one loaded card matters even when the total looks fine.`,
        tone: "attention",
      };
    },
    (rows) => {
      const total = sum(rows.map((r) => r.utilised));
      const limit = sum(rows.map((r) => r.limit));
      return {
        badge: "Overall",
        headline: `${formatPercent(percentOf(total, limit))} of total limit is drawn`,
        detail: `${formatMoney(total)} against ${formatMoney(limit)}. Utilisation is measured on the statement date, not the due date — paying early in the cycle lowers what gets reported.`,
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const next = rows.reduce((a, b) => (a.dueDate < b.dueDate ? a : b));
      const days = Math.round((new Date(next.dueDate).getTime() - Date.now()) / 86_400_000);
      return {
        badge: `${days} days`,
        headline: `${next.card} is due next`,
        detail: `${formatMoney(next.utilised)} outstanding. Revolving a card balance costs roughly 36–42% a year, which is more than any sleeve in this portfolio earns.`,
      };
    },
    () => ({
      badge: "Not stored",
      headline: "No CVV is held anywhere in this app",
      detail:
        "Cards keep the last four digits only. The CVV is not stored encrypted, not hashed, not at all — there is no legitimate reason for a tracker to hold one.",
    }),
  ],

  empty: {
    headline: "No cards recorded",
    detail:
      "Add a card to track its limit, utilisation and due date. Only the last four digits are stored, and never the CVV.",
    actionLabel: "Add a card",
  },

  notes: {
    title: "How this is counted",
    notes: [
      { heading: "A liability, not a sleeve", body: "The outstanding balance subtracts from net worth and takes no part in the allocation targets." },
      { heading: "Utilisation is a statement-date snapshot", body: "The reported figure is whatever was outstanding when the statement generated, not the balance on the due date." },
      { heading: "Last four only", body: "Card numbers are truncated on entry. Nothing else about the card is stored in the clear." },
    ],
  },
});
