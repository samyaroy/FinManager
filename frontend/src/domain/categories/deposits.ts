import { useDeposits, type Deposit } from "@/api/queries/instruments";
import { subtract, sum } from "@/money/Money";
import { formatMoney } from "@/money/format";
import { badge, cash, date, stack, text } from "./cells";
import { defineCategory } from "./types";

const DAY = 86_400_000;

function daysTo(iso: string): number {
  return Math.round((new Date(iso).getTime() - Date.now()) / DAY);
}

export const deposits = defineCategory<Deposit>({
  key: "deposits",
  title: "Deposits",
  subtitle: "Fixed and recurring deposits, MIS, NSC",
  group: "investable",
  accent: "cat-deposits",
  useData: useDeposits,
  valueOf: (row) => row.principal,
  investedOf: (row) => row.principal,
  allocation: { targeted: true, targetPct: 15 },

  stats: [
    {
      label: "Principal",
      value: (rows) => cash(sum(rows.map((r) => r.principal))),
      sub: (rows) => `${rows.length} deposits`,
    },
    {
      label: "At maturity",
      value: (rows) => cash(sum(rows.map((r) => r.maturityValue))),
      sub: (rows) =>
        `${formatMoney(subtract(sum(rows.map((r) => r.maturityValue)), sum(rows.map((r) => r.principal))))} of interest`,
    },
    {
      label: "Maturing in 90 days",
      value: (rows) => text(String(rows.filter((r) => r.status === "active" && daysTo(r.matures) <= 90 && daysTo(r.matures) >= 0).length)),
      sub: () => "Nothing rolls over on its own",
    },
    {
      label: "Already matured",
      value: (rows) => text(String(rows.filter((r) => r.status === "matured").length)),
      sub: (rows) => formatMoney(sum(rows.filter((r) => r.status === "matured").map((r) => r.maturityValue))),
    },
    {
      label: "Best rate",
      value: (rows) => text(rows.length ? `${Math.max(...rows.map((r) => r.ratePct)).toFixed(2)}%` : "—"),
      sub: () => "Across active and matured",
    },
  ],

  spreads: [
    { title: "By institution", groupBy: (row) => row.institution, weightOf: (row) => row.principal },
    { title: "By instrument type", groupBy: (row) => row.type, weightOf: (row) => row.principal },
  ],

  columns: [
    {
      key: "institution",
      header: "Institution",
      cell: (row) => stack(text(row.institution, { strong: true }), `${row.type} · ${row.ratePct}%`),
      sortValue: (row) => row.institution,
    },
    { key: "type", header: "Type", cell: (row) => badge(row.type, "secondary"), sortValue: (row) => row.type },
    { key: "bookedVia", header: "Booked via", cell: (row) => text(row.bookedVia, { muted: true }), secondary: true },
    { key: "opened", header: "Opened", align: "right", cell: (row) => date(row.opened), sortValue: (row) => row.opened, secondary: true },
    {
      key: "matures",
      header: "Matures",
      align: "right",
      cell: (row) => date(row.matures, true),
      sortValue: (row) => row.matures,
    },
    {
      key: "status",
      header: "Status",
      cell: (row) => {
        if (row.status === "matured") return badge("Matured", "brass");
        const days = daysTo(row.matures);
        if (days <= 90) return badge(`${days}d left`, "accent");
        return badge("Active", "secondary");
      },
      sortValue: (row) => row.status,
    },
    {
      key: "principal",
      header: "Principal",
      align: "right",
      cell: (row) => cash(row.principal),
      sortValue: (row) => Number(row.principal.minor),
    },
    {
      key: "maturityValue",
      header: "Maturity value",
      align: "right",
      cell: (row) => cash(row.maturityValue),
      sortValue: (row) => Number(row.maturityValue.minor),
    },
  ],

  observations: [
    (rows) => {
      const matured = rows.filter((r) => r.status === "matured");
      if (matured.length === 0) return null;
      return {
        badge: "Idle",
        headline: `${matured.length} of ${rows.length} deposits have matured`,
        detail: `${formatMoney(sum(matured.map((r) => r.maturityValue)))} has come due and is not showing as reinvested. Matured proceeds usually sit in a savings account earning a third of the rate.`,
        tone: "attention",
      };
    },
    (rows) => {
      const soon = rows.filter((r) => r.status === "active" && daysTo(r.matures) >= 0 && daysTo(r.matures) <= 90);
      if (soon.length === 0) return null;
      const next = soon.reduce((a, b) => (a.matures < b.matures ? a : b));
      return {
        badge: `${daysTo(next.matures)} days`,
        headline: `${soon.length} ${soon.length === 1 ? "deposit matures" : "deposits mature"} within 90 days`,
        detail: `The nearest is ${next.institution} ${next.type} at ${formatMoney(next.maturityValue)}. Auto-renewal, where it exists, renews at the prevailing rate, not the booked one.`,
        tone: "attention",
      };
    },
    (rows) => {
      const byInstitution = new Map<string, number>();
      for (const row of rows) {
        byInstitution.set(row.institution, (byInstitution.get(row.institution) ?? 0) + Number(row.principal.minor));
      }
      const top = [...byInstitution.entries()].sort((a, b) => b[1] - a[1])[0];
      if (!top) return null;
      const total = rows.reduce((acc, r) => acc + Number(r.principal.minor), 0);
      const share = (top[1] / total) * 100;
      if (share < 40) return null;
      return {
        badge: "Concentration",
        headline: `${top[0]} holds ${share.toFixed(0)}% of deposit principal`,
        detail: `Deposit insurance under DICGC covers ₹5,00,000 per depositor per bank, principal and interest together. Anything above that in one bank is uninsured.`,
      };
    },
    (rows) => {
      const spread = rows.map((r) => r.ratePct);
      if (spread.length < 2) return null;
      const gap = Math.max(...spread) - Math.min(...spread);
      if (gap < 1) return null;
      return {
        badge: "Rate spread",
        headline: `${gap.toFixed(2)} percentage points between the best and worst rate`,
        detail: `Rates run from ${Math.min(...spread).toFixed(2)}% to ${Math.max(...spread).toFixed(2)}%. The gap is worth checking when the lower ones come up for renewal.`,
      };
    },
  ],

  empty: {
    headline: "No deposits recorded",
    detail:
      "Record a deposit's principal, rate, frequency and tenure once and its whole interest schedule generates itself in Income mode.",
    actionLabel: "Add a deposit",
  },

  notes: {
    title: "What to watch",
    notes: [
      {
        heading: "Maturity is not reinvestment",
        body: "A matured deposit stops earning its booked rate. Unless it was set to renew, the money is sitting in a savings account at a fraction of it.",
      },
      {
        heading: "TDS applies above ₹40,000",
        body: "Bank interest above ₹40,000 in a financial year attracts TDS under section 194A. It is credited against your PAN and appears in Form 26AS.",
      },
      {
        heading: "Cumulative deposits pay once",
        body: "A cumulative FD generates a single income row on maturity, but interest accrues annually and is taxable as it accrues, not when it lands.",
      },
    ],
  },
});
