import { useInsurance, type Policy } from "@/api/queries/insurance";
import { isZero, sum, zero } from "@/money/Money";
import { formatMoney } from "@/money/format";
import { badge, cash, date, stack, text } from "./cells";
import { defineCategory } from "./types";

export const insuranceHealth = defineCategory<Policy>({
  key: "insurance-health",
  title: "Health cover",
  subtitle: "Retail and employer group policies",
  group: "protection",
  accent: "cat-equity-in",
  useData: () => useInsurance("health"),
  valueOf: () => zero(),
  allocation: { targeted: false, reason: "Protection, not an investment sleeve" },

  stats: [
    { label: "Total cover", value: (rows) => cash(sum(rows.map((r) => r.cover)), { compact: true }), sub: (rows) => `${rows.length} policies` },
    {
      label: "Retail cover",
      value: (rows) => cash(sum(rows.filter((r) => r.subtype !== "Group").map((r) => r.cover)), { compact: true }),
      sub: () => "Portable; survives a job change",
    },
    {
      label: "Employer cover",
      value: (rows) => cash(sum(rows.filter((r) => r.subtype === "Group").map((r) => r.cover)), { compact: true }),
      sub: () => "Ends with the job",
    },
    { label: "Annual premium", value: (rows) => cash(sum(rows.map((r) => r.annualPremium))), sub: () => "80D deductible" },
  ],

  spreads: [{ title: "Cover by policy", groupBy: (row) => row.policy, weightOf: (row) => row.cover }],

  columns: [
    { key: "policy", header: "Policy", cell: (row) => stack(text(row.policy, { strong: true }), row.number), sortValue: (row) => row.policy },
    { key: "type", header: "Type", cell: (row) => badge(row.subtype, row.subtype === "Group" ? "accent" : "secondary"), sortValue: (row) => row.subtype },
    { key: "insurer", header: "Insurer", cell: (row) => text(row.insurer), sortValue: (row) => row.insurer },
    { key: "cover", header: "Cover", align: "right", cell: (row) => cash(row.cover, { compact: true }), sortValue: (row) => Number(row.cover.minor) },
    {
      key: "premium",
      header: "Annual premium",
      align: "right",
      // A group policy the employer pays for is genuinely ₹0 to you, which is
      // different from a premium nobody has recorded.
      cell: (row) => (isZero(row.annualPremium) ? text("Paid by employer", { muted: true }) : cash(row.annualPremium)),
      sortValue: (row) => Number(row.annualPremium.minor),
    },
    { key: "renewal", header: "Renewal", align: "right", cell: (row) => date(row.renewal, true), sortValue: (row) => row.renewal },
    { key: "nominee", header: "Nominee", cell: (row) => (row.nominee ? badge(row.nominee, "secondary") : badge("Not set", "loss")), sortValue: (row) => row.nominee ?? "" },
    { key: "section", header: "Section", cell: (row) => (row.deductionSection ? badge(row.deductionSection, "brass") : text("")), sortValue: (row) => row.deductionSection ?? "" },
  ],

  observations: [
    (rows) => {
      const group = rows.filter((r) => r.subtype === "Group");
      if (group.length === 0) return null;
      const groupCover = sum(group.map((r) => r.cover));
      const total = sum(rows.map((r) => r.cover));
      const share = (Number(groupCover.minor) / Number(total.minor)) * 100;
      return {
        badge: "Employer cover",
        headline: `${share.toFixed(0)}% of health cover ends with the job`,
        detail: `${formatMoney(groupCover, { compact: true })} of ${formatMoney(total, { compact: true })} is employer group cover. It stops on your last working day, and a fresh retail policy then starts its waiting periods from zero.`,
        tone: "attention",
      };
    },
    (rows) => {
      const retail = rows.filter((r) => r.subtype !== "Group");
      if (retail.length === 0) return null;
      return {
        badge: "Benchmark",
        headline: `${formatMoney(sum(retail.map((r) => r.cover)), { compact: true })} of portable cover`,
        detail:
          "A common convention for a metro family is ₹10–15 lakh of floater cover, topped up with a super top-up. That is a convention, not advice.",
      };
    },
    (rows) => {
      const premium = sum(rows.map((r) => r.annualPremium));
      return {
        badge: "80D",
        headline: `${formatMoney(premium)} of premium counts towards 80D`,
        detail:
          "The ceiling is ₹25,000 for yourself and family, and another ₹50,000 for senior-citizen parents. Old regime only — 80D does not exist under the new one.",
      };
    },
  ],

  empty: {
    headline: "No health policies recorded",
    detail:
      "Add retail and employer policies separately — they behave differently. One is portable and one ends with the job.",
    actionLabel: "Add a policy",
  },

  notes: {
    title: "Health cover in practice",
    notes: [
      { heading: "Employer cover is not your cover", body: "It ends with the job, and it ends at exactly the moment a new insurer will look hardest at your medical history." },
      { heading: "Waiting periods restart", body: "Pre-existing conditions carry a two-to-four-year wait on a new policy. Porting an existing retail policy preserves the credit; starting fresh does not." },
      { heading: "Room-rent caps bite", body: "A sub-limit on room rent proportionally reduces every other head of the claim, not just the room charge." },
    ],
  },
});
