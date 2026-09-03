import { useBonds, type Bond } from "@/api/queries/instruments";
import { multiply, percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { badge, cash, date, isin, qty, stack, text } from "./cells";
import { defineCategory } from "./types";

const PAYMENTS_PER_YEAR: Record<Bond["frequency"], number> = {
  monthly: 12,
  quarterly: 4,
  half_yearly: 2,
  annual: 1,
  on_maturity: 0,
};

/** A year of coupons at the stated rate on the amount invested. */
function annualCoupon(row: Bond) {
  const perYear = PAYMENTS_PER_YEAR[row.frequency];
  return multiply(row.invested, (row.couponPct / 100) * (perYear > 0 ? 1 : 0));
}

export const bonds = defineCategory<Bond>({
  key: "bonds",
  title: "Bonds & SGB",
  subtitle: "Sovereign gold bonds, NCDs and tax-free issues",
  group: "investable",
  accent: "cat-bonds",
  useData: useBonds,
  valueOf: (row) => row.current,
  investedOf: (row) => row.invested,
  allocation: { targeted: true, targetPct: 9 },

  stats: [
    { label: "Current value", value: (rows) => cash(sum(rows.map((r) => r.current))), sub: (rows) => `${rows.length} holdings` },
    { label: "Invested", value: (rows) => cash(sum(rows.map((r) => r.invested))) },
    {
      label: "Unrealised",
      value: (rows) => cash(subtract(sum(rows.map((r) => r.current)), sum(rows.map((r) => r.invested)))),
      sub: (rows) =>
        formatPercent(
          percentOf(subtract(sum(rows.map((r) => r.current)), sum(rows.map((r) => r.invested))), sum(rows.map((r) => r.invested))),
        ),
    },
    {
      label: "Coupon income",
      value: (rows) => cash(sum(rows.map(annualCoupon))),
      sub: () => "Per year, at face value",
    },
  ],

  spreads: [{ title: "By bond type", groupBy: (row) => row.bondType, weightOf: (row) => row.current }],

  columns: [
    { key: "scheme", header: "Scheme", cell: (row) => stack(text(row.scheme, { strong: true }), row.issuer), sortValue: (row) => row.scheme },
    { key: "issuer", header: "Issuer", cell: (row) => text(row.issuer, { muted: true }), secondary: true },
    { key: "isin", header: "ISIN", cell: (row) => isin(row.isin, row.isinStatus) },
    { key: "units", header: "Units", align: "right", cell: (row) => qty(row.units, 0), sortValue: (row) => Number(row.units.units) },
    { key: "heldVia", header: "Held via", cell: (row) => text(row.heldVia), sortValue: (row) => row.heldVia },
    { key: "demat", header: "Demat", cell: (row) => text(row.demat, { muted: true }), secondary: true },
    { key: "matures", header: "Matures", align: "right", cell: (row) => date(row.matures, true), sortValue: (row) => row.matures },
    { key: "type", header: "Type", cell: (row) => badge(row.bondType, "secondary"), sortValue: (row) => row.bondType },
    { key: "invested", header: "Invested", align: "right", cell: (row) => cash(row.invested), sortValue: (row) => Number(row.invested.minor), secondary: true },
    { key: "current", header: "Current", align: "right", cell: (row) => cash(row.current), sortValue: (row) => Number(row.current.minor) },
  ],

  observations: [
    (rows) => {
      const sgb = rows.filter((r) => r.bondType === "SGB");
      if (sgb.length === 0) return null;
      const value = sum(sgb.map((r) => r.current));
      const cost = sum(sgb.map((r) => r.invested));
      return {
        badge: "SGB",
        headline: `Gold bonds are up ${formatPercent(percentOf(subtract(value, cost), cost))} on cost`,
        detail: `${formatMoney(value)} against ${formatMoney(cost)} invested. Held to maturity, the capital gain on an SGB is exempt — selling on the exchange before then is not.`,
      };
    },
    (rows) => {
      const unresolved = rows.filter((r) => r.isinStatus === "unresolved");
      if (unresolved.length === 0) return null;
      return {
        badge: "Identifier",
        headline: `${unresolved.length} ${unresolved.length === 1 ? "bond has" : "bonds have"} no ISIN on file`,
        detail: `${unresolved.map((r) => r.scheme).join(", ")}. Without an ISIN the holding cannot be matched against a broker statement or a CAS import.`,
        tone: "attention",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const next = rows.reduce((a, b) => (a.matures < b.matures ? a : b));
      const days = Math.round((new Date(next.matures).getTime() - Date.now()) / 86_400_000);
      return {
        badge: `${days} days`,
        headline: `${next.scheme} matures first`,
        detail: `${formatMoney(next.current)} at current value. SGBs redeem at the average of the closing gold price over the three business days before maturity, not at the price on the day.`,
      };
    },
    (rows) => {
      const taxFree = rows.filter((r) => r.bondType === "Tax-free");
      if (taxFree.length === 0) return null;
      const avg = taxFree.reduce((acc, r) => acc + r.couponPct, 0) / taxFree.length;
      return {
        badge: "Tax-free",
        headline: `${avg.toFixed(2)}% tax-free is worth more than it looks`,
        detail: `At a 30% marginal rate, a ${avg.toFixed(2)}% tax-free coupon is equivalent to roughly ${(avg / 0.7).toFixed(2)}% taxable. These issues are no longer sold.`,
      };
    },
  ],

  empty: {
    headline: "No bonds recorded",
    detail:
      "Record the issuer, coupon rate and payout frequency once. Every future coupon then generates itself as a dated row in Income mode.",
    actionLabel: "Add a bond",
  },

  notes: {
    title: "Bond mechanics",
    notes: [
      {
        heading: "Accrual is not receipt",
        body: "Interest accrues continuously but pays on a schedule. The generated rows here are predictions; the bank's actual credit wins.",
      },
      {
        heading: "SGB coupons are taxable",
        body: "The 2.5% coupon is taxable as income from other sources. Only the capital gain at maturity is exempt.",
      },
      {
        heading: "TDS on NCD coupons",
        body: "Interest on listed debentures attracts TDS under section 193 above ₹5,000 in a financial year.",
      },
    ],
  },
});
