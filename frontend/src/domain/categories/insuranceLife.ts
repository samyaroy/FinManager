import { useInsurance, type Policy } from "@/api/queries/insurance";
import { divide, sum, toNumber, zero } from "@/money/Money";
import { formatMoney } from "@/money/format";
import { badge, cash, cashOrEmpty, date, stack, text } from "./cells";
import { defineCategory } from "./types";

export const insuranceLife = defineCategory<Policy>({
  key: "insurance-life",
  title: "Life cover",
  subtitle: "Term and endowment policies in force",
  group: "protection",
  accent: "cat-ppf",
  useData: () => useInsurance("life"),
  /** Surrender value, not cover, is what the policy is *worth* on the balance sheet. */
  valueOf: (row) => row.surrenderValue ?? zero(),

  /** Protective, not investable — no target weight. */
  allocation: { targeted: false, reason: "Protection, not an investment sleeve" },

  stats: [
    { label: "Cover in force", value: (rows) => cash(sum(rows.map((r) => r.cover)), { compact: true }), sub: (rows) => `${rows.length} policies` },
    { label: "Annual premium", value: (rows) => cash(sum(rows.map((r) => r.annualPremium))) },
    {
      label: "Cost per ₹1L cover",
      value: (rows) => {
        const lakhsOfCover = toNumber(sum(rows.map((r) => r.cover))) / 100_000;
        if (lakhsOfCover === 0) return text("—");
        return cash(divide(sum(rows.map((r) => r.annualPremium)), lakhsOfCover));
      },
      sub: () => "Blended across policies",
    },
    {
      label: "Surrender value",
      value: (rows) => cash(sum(rows.filter((r) => r.surrenderValue).map((r) => r.surrenderValue!))),
      sub: () => "Endowment policies only",
    },
  ],

  spreads: [{ title: "Cover by policy type", groupBy: (row) => row.subtype, weightOf: (row) => row.cover }],

  columns: [
    { key: "policy", header: "Policy", cell: (row) => stack(text(row.policy, { strong: true }), row.number), sortValue: (row) => row.policy },
    { key: "type", header: "Type", cell: (row) => badge(row.subtype, row.subtype === "Term" ? "secondary" : "accent"), sortValue: (row) => row.subtype },
    { key: "insurer", header: "Insurer", cell: (row) => text(row.insurer), sortValue: (row) => row.insurer },
    { key: "cover", header: "Cover", align: "right", cell: (row) => cash(row.cover, { compact: true }), sortValue: (row) => Number(row.cover.minor) },
    { key: "premium", header: "Annual premium", align: "right", cell: (row) => cash(row.annualPremium), sortValue: (row) => Number(row.annualPremium.minor) },
    { key: "renewal", header: "Renewal", align: "right", cell: (row) => date(row.renewal, true), sortValue: (row) => row.renewal },
    {
      key: "nominee",
      header: "Nominee",
      cell: (row) => (row.nominee ? badge(row.nominee, "secondary") : badge("Not set", "loss")),
      sortValue: (row) => row.nominee ?? "",
    },
    { key: "surrender", header: "Surrender value", align: "right", cell: (row) => cashOrEmpty(row.surrenderValue), sortValue: (row) => Number(row.surrenderValue?.minor ?? 0), secondary: true },
    { key: "section", header: "Section", cell: (row) => (row.deductionSection ? badge(row.deductionSection, "brass") : text("")), sortValue: (row) => row.deductionSection ?? "" },
  ],

  observations: [
    (rows) => {
      const missing = rows.filter((r) => !r.nominee);
      if (missing.length === 0) return null;
      return {
        badge: "Nominee",
        headline: `${missing.length} ${missing.length === 1 ? "policy has" : "policies have"} no nominee on record`,
        detail: `${missing.map((r) => r.policy).join(", ")}. A missing nominee does not void the claim, but it turns a four-week settlement into a succession-certificate exercise.`,
        tone: "attention",
      };
    },
    (rows) => {
      const term = rows.filter((r) => r.subtype === "Term");
      const endowment = rows.filter((r) => r.subtype !== "Term");
      if (term.length === 0 || endowment.length === 0) return null;
      const termRate = Number(sum(term.map((r) => r.annualPremium)).minor) / Number(sum(term.map((r) => r.cover)).minor);
      const endowmentRate = Number(sum(endowment.map((r) => r.annualPremium)).minor) / Number(sum(endowment.map((r) => r.cover)).minor);
      return {
        badge: "Cost of cover",
        headline: `Endowment cover costs about ${(endowmentRate / termRate).toFixed(0)}× what term cover does`,
        detail: `${formatMoney(sum(endowment.map((r) => r.annualPremium)))} a year buys ${formatMoney(sum(endowment.map((r) => r.cover)), { compact: true })}; ${formatMoney(sum(term.map((r) => r.annualPremium)))} buys ${formatMoney(sum(term.map((r) => r.cover)), { compact: true })}. The difference is a savings product bundled into an insurance wrapper.`,
        tone: "attention",
      };
    },
    (rows) => {
      const cover = sum(rows.map((r) => r.cover));
      return {
        badge: "Benchmark",
        headline: `${formatMoney(cover, { compact: true })} of cover in force`,
        detail:
          "A common convention is ten to twelve times annual income. That is a convention, not advice, and it ignores existing assets and dependants entirely.",
      };
    },
  ],

  empty: {
    headline: "No life policies recorded",
    detail: "Add a policy to track its renewal date, its nominee status and the 80C deduction it carries.",
    actionLabel: "Add a policy",
  },

  notes: {
    title: "What people miss",
    notes: [
      { heading: "Employer cover ends with the job", body: "Group life cover terminates on your last working day, usually at the point you are least able to underwrite a new policy." },
      { heading: "Endowment is expensive cover", body: "Per rupee of protection, an endowment policy costs many times what term does. The rest is a low-return savings plan you cannot exit cheaply." },
      { heading: "A missing nominee delays the claim", body: "The money is still payable, but the family has to prove entitlement instead of simply claiming it." },
      { heading: "80C is old-regime only", body: "The premium deduction does not exist under the new regime. The death benefit is exempt under 10(10D) either way." },
    ],
  },
});
