import { usePpf, type PpfAccount } from "@/api/queries/instruments";
import { money, percentOf, subtract, sum } from "@/money/Money";
import { formatMoney, formatPercent } from "@/money/format";
import { cash, date, stack, text } from "./cells";
import { defineCategory } from "./types";

/** The statutory annual ceiling. Stated in the UI, not left as a footnote. */
const PPF_ANNUAL_CEILING = money("150000");

export const ppf = defineCategory<PpfAccount>({
  key: "ppf",
  title: "PPF",
  subtitle: "Public Provident Fund — fifteen-year lock, EEE treatment",
  group: "investable",
  accent: "cat-ppf",
  useData: usePpf,
  valueOf: (row) => row.balance,
  allocation: { targeted: true, targetPct: 10 },

  stats: [
    { label: "Balance", value: (rows) => cash(sum(rows.map((r) => r.balance))), sub: (rows) => `${rows.length} account${rows.length === 1 ? "" : "s"}` },
    {
      label: "Contributed this FY",
      value: (rows) => cash(sum(rows.map((r) => r.contributedThisFy))),
      sub: () => `of ${formatMoney(PPF_ANNUAL_CEILING)} ceiling`,
    },
    {
      label: "Headroom left",
      value: (rows) => cash(subtract(PPF_ANNUAL_CEILING, sum(rows.map((r) => r.contributedThisFy)))),
      sub: () => "Deposit by 5 April for full-year interest",
    },
    {
      label: "Matures",
      value: (rows) => (rows.length ? date(rows[0].matures) : text("—")),
      sub: () => "Extendable in five-year blocks",
    },
  ],

  spreads: [],

  columns: [
    { key: "institution", header: "Institution", cell: (row) => stack(text(row.institution, { strong: true }), row.branch), sortValue: (row) => row.institution },
    { key: "account", header: "Account", cell: (row) => text(row.account, { muted: true }) },
    { key: "branch", header: "Branch", cell: (row) => text(row.branch, { muted: true }), secondary: true },
    { key: "opened", header: "Opened", align: "right", cell: (row) => date(row.opened), sortValue: (row) => row.opened },
    { key: "matures", header: "Matures", align: "right", cell: (row) => date(row.matures), sortValue: (row) => row.matures },
    { key: "contributed", header: "This FY", align: "right", cell: (row) => cash(row.contributedThisFy), sortValue: (row) => Number(row.contributedThisFy.minor) },
    { key: "balance", header: "Balance", align: "right", cell: (row) => cash(row.balance), sortValue: (row) => Number(row.balance.minor) },
  ],

  observations: [
    (rows) => {
      const contributed = sum(rows.map((r) => r.contributedThisFy));
      const headroom = subtract(PPF_ANNUAL_CEILING, contributed);
      if (Number(headroom.minor) <= 0) {
        return {
          badge: "Ceiling reached",
          headline: "This year's PPF ceiling is fully used",
          detail: `${formatMoney(contributed)} contributed. Deposits above ₹1,50,000 in a financial year earn no interest and no deduction.`,
        };
      }
      return {
        badge: "Headroom",
        headline: `${formatMoney(headroom)} of contribution room is unused`,
        detail: `${formatPercent(percentOf(contributed, PPF_ANNUAL_CEILING), 0)} of the ₹1,50,000 ceiling is used this year. Interest is calculated on the lowest balance between the 5th and the last day of each month, so a deposit made on the 6th earns nothing that month.`,
        tone: "attention",
      };
    },
    (rows) => {
      if (rows.length === 0) return null;
      const row = rows[0];
      const yearsLeft = (new Date(row.matures).getTime() - Date.now()) / (365.25 * 86_400_000);
      return {
        badge: "Tenure",
        headline: `${yearsLeft.toFixed(1)} years to maturity`,
        detail: `Opened ${row.opened}. The account can be extended in five-year blocks, with or without further contributions, and partial withdrawal is allowed from the seventh year.`,
      };
    },
    () => ({
      badge: "EEE",
      headline: "Contribution, interest and maturity are all exempt",
      detail:
        "PPF is one of the few genuinely EEE instruments left. The deduction is under 80C and only in the old regime; the interest and maturity proceeds are exempt in both.",
    }),
  ],

  empty: {
    headline: "No PPF account recorded",
    detail:
      "Add the account to track the annual contribution window and see the balance against the ₹1,50,000 ceiling.",
    actionLabel: "Add a PPF account",
  },

  notes: {
    title: "The two dates that matter",
    notes: [
      {
        heading: "The 5th of the month",
        body: "Interest accrues on the lowest balance between the 5th and the month end. A deposit on the 6th earns nothing until the following month.",
      },
      {
        heading: "5 April",
        body: "A lump sum deposited on or before 5 April earns interest for the full financial year. The same amount on 6 April earns eleven months of it.",
      },
      {
        heading: "The deduction is old-regime only",
        body: "Section 80C does not exist under the new regime. The interest stays exempt either way.",
      },
    ],
  },
});
