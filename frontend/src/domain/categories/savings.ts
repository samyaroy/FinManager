import { useAccounts, type Account } from "@/api/queries/accounts";
import { add, isNegative, percentOf, subtract, sum, zero } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { relativeTime } from "../freshness";
import { badge, cash, cells, date, empty, stack, text, weight } from "./cells";
import { defineCategory } from "./types";

export const savings = defineCategory<Account>({
  key: "savings",
  title: "Savings",
  subtitle: "Bank accounts and the cash floor beneath them",
  group: "investable",
  accent: "cat-savings",
  useData: useAccounts,
  valueOf: (row) => row.balance,
  allocation: { targeted: true, targetPct: 8 },

  stats: [
    {
      label: "Total balance",
      value: (rows) => cash(sum(rows.map((r) => r.balance))),
      sub: (rows) => `${rows.length} accounts`,
    },
    {
      label: "Accounts",
      value: (rows) => text(String(rows.length)),
      sub: (rows) => `${rows.filter((r) => r.status === "dormant").length} dormant`,
    },
    {
      label: "Below floor",
      value: (rows) => text(String(rows.filter(isUnderFloor).length)),
      sub: () => "Operating accounts only",
    },
    {
      label: "Largest account",
      value: (rows) => {
        const top = largest(rows);
        return top ? weight(percentOf(top.balance, sum(rows.map((r) => r.balance)))) : empty;
      },
      sub: (rows) => largest(rows)?.institution ?? "—",
    },
  ],

  spreads: [{ title: "By institution", groupBy: (row) => row.institution, weightOf: (row) => row.balance }],

  columns: [
    {
      key: "account",
      header: "Account",
      cell: (row) => stack(text(row.nickname, { strong: true }), row.institution),
      sortValue: (row) => row.nickname,
    },
    { key: "purpose", header: "Purpose", cell: (row) => text(row.purpose, { muted: true }), secondary: true },
    { key: "branch", header: "Branch", cell: (row) => text(row.branch, { muted: true }), secondary: true },
    { key: "holder", header: "Holder", cell: (row) => text(row.holder), secondary: true },
    {
      key: "status",
      header: "Status",
      cell: (row) =>
        row.status === "dormant"
          ? badge("Dormant", "brass")
          : isUnderFloor(row)
            ? badge("Below floor", "loss")
            : badge("Active", "secondary"),
      sortValue: (row) => row.status,
    },
    {
      key: "balance",
      header: "Balance",
      align: "right",
      cell: (row) => cash(row.balance),
      sortValue: (row) => Number(row.balance.minor),
    },
    {
      key: "threshold",
      header: "Floor / target",
      align: "right",
      cell: (row) =>
        row.threshold
          ? cells(cash(row.threshold), badge(row.thresholdMode === "floor" ? "Floor" : "Target", "outline"))
          : empty,
      sortValue: (row) => Number(row.threshold?.minor ?? 0),
      secondary: true,
    },
    {
      key: "gap",
      header: "Gap",
      align: "right",
      // A floor breach is a problem; being below an accumulation target is not.
      cell: (row) => (row.gap ? cash(row.gap, { compact: false }) : empty),
      sortValue: (row) => Number(row.gap?.minor ?? 0),
    },
    {
      key: "updated",
      header: "Updated",
      align: "right",
      cell: (row) => date(row.lastUpdated, true),
      sortValue: (row) => row.lastUpdated,
      secondary: true,
    },
  ],

  observations: [
    (rows) => {
      const total = sum(rows.map((r) => r.balance));
      const top = largest(rows);
      if (!top || rows.length < 2) return null;
      const share = percentOf(top.balance, total);
      if (share < 60) return null;
      return {
        badge: "Concentration",
        headline: `${formatPercent(share, 0)} of the balance is in one account`,
        detail: `${top.nickname} at ${top.institution} holds ${formatMoney(top.balance)} of ${formatMoney(total)}. A single bank outage takes that much liquidity with it.`,
        tone: "attention",
      };
    },
    (rows) => {
      const breached = rows.filter(isUnderFloor);
      if (breached.length === 0) return null;
      const shortfall = breached.reduce(
        (acc, row) => add(acc, subtract(row.threshold!, row.balance)),
        zero(),
      );
      return {
        badge: "Below floor",
        headline: `${breached.length} operating ${breached.length === 1 ? "account is" : "accounts are"} under the floor`,
        detail: `${breached.map((r) => r.nickname).join(", ")} — short by ${formatMoney(shortfall)} in total. Standing instructions clear from these accounts.`,
        tone: "attention",
      };
    },
    (rows) => {
      const dormant = rows.filter((r) => r.status === "dormant");
      if (dormant.length === 0) return null;
      const held = sum(dormant.map((r) => r.balance));
      return {
        badge: "Dormant",
        headline: `${formatMoney(held)} sits in ${dormant.length} dormant ${dormant.length === 1 ? "account" : "accounts"}`,
        detail: `${dormant.map((r) => `${r.nickname} (last updated ${relativeTime(r.lastUpdated)})`).join(", ")}. Banks reclassify accounts as inoperative after twelve months of no customer-led activity.`,
      };
    },
    (rows) => {
      const accumulating = rows.filter((r) => r.thresholdMode === "target" && r.threshold);
      if (accumulating.length === 0) return null;
      const row = accumulating[0];
      const progress = percentOf(row.balance, row.threshold!);
      return {
        badge: "Emergency fund",
        headline: `${row.nickname} is ${formatPercent(progress, 0)} of the way to its target`,
        detail: `${formatMoney(row.balance)} against ${formatMoney(row.threshold!)}. This is a target, not a floor — being below it is progress, not a breach.`,
      };
    },
  ],

  empty: {
    headline: "No accounts recorded",
    detail:
      "Add the accounts that hold your cash. Each one carries either a floor — the balance it must not drop below — or a target it is accumulating towards.",
    actionLabel: "Add an account",
  },

  notes: {
    title: "How balances work here",
    notes: [
      {
        heading: "Floor and target are opposites",
        body: "The sheet used one column for both. An operating account below its floor is a problem; an accumulating account below its target is simply not finished yet.",
      },
      {
        heading: "Balances are a series",
        body: "Each recording appends a snapshot rather than overwriting a cell, which is the only reason the history can be plotted at all.",
      },
      {
        heading: "Hand-entered",
        body: "No free feed reports a bank balance, so every figure here is as current as the day you last recorded it. The square freshness mark says so.",
      },
    ],
  },
});

function isUnderFloor(row: Account): boolean {
  return row.thresholdMode === "floor" && !!row.gap && isNegative(row.gap);
}

function largest(rows: readonly Account[]): Account | null {
  if (rows.length === 0) return null;
  return rows.reduce((top, row) => (row.balance.minor > top.balance.minor ? row : top));
}
