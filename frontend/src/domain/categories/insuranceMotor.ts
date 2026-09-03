import { useInsurance, type Policy } from "@/api/queries/insurance";
import { sum, zero } from "@/money/Money";
import { formatMoney } from "@/money/format";
import { badge, cash, date, stack, text } from "./cells";
import { defineCategory } from "./types";

const DAY = 86_400_000;

export const insuranceMotor = defineCategory<Policy>({
  key: "insurance-motor",
  title: "Motor cover",
  subtitle: "Comprehensive policies — the IDV doubles as a valuation",
  group: "protection",
  accent: "cat-vehicle",
  useData: () => useInsurance("motor"),
  valueOf: () => zero(),
  allocation: { targeted: false, reason: "Protection, not an investment sleeve" },

  stats: [
    { label: "Total IDV", value: (rows) => cash(sum(rows.map((r) => r.cover))), sub: (rows) => `${rows.length} policies` },
    { label: "Annual premium", value: (rows) => cash(sum(rows.map((r) => r.annualPremium))) },
    {
      label: "Next renewal",
      value: (rows) => (rows.length ? date(rows.reduce((a, b) => (a.renewal < b.renewal ? a : b)).renewal) : text("—")),
      sub: () => "Driving uninsured is an offence",
    },
    {
      label: "Premium as % of IDV",
      value: (rows) => {
        const idv = Number(sum(rows.map((r) => r.cover)).minor);
        if (idv === 0) return text("—");
        return text(`${((Number(sum(rows.map((r) => r.annualPremium)).minor) / idv) * 100).toFixed(2)}%`);
      },
    },
  ],

  spreads: [],

  columns: [
    { key: "policy", header: "Policy", cell: (row) => stack(text(row.policy, { strong: true }), row.number), sortValue: (row) => row.policy },
    { key: "type", header: "Type", cell: (row) => badge(row.subtype, "secondary"), sortValue: (row) => row.subtype },
    { key: "insurer", header: "Insurer", cell: (row) => text(row.insurer), sortValue: (row) => row.insurer },
    { key: "cover", header: "IDV", align: "right", cell: (row) => cash(row.cover), sortValue: (row) => Number(row.cover.minor) },
    { key: "premium", header: "Annual premium", align: "right", cell: (row) => cash(row.annualPremium), sortValue: (row) => Number(row.annualPremium.minor) },
    {
      key: "renewal",
      header: "Renewal",
      align: "right",
      cell: (row) => date(row.renewal, true),
      sortValue: (row) => row.renewal,
    },
    {
      key: "urgency",
      header: "Status",
      cell: (row) => {
        const days = Math.round((new Date(row.renewal).getTime() - Date.now()) / DAY);
        if (days < 0) return badge("Lapsed", "loss");
        if (days <= 30) return badge(`${days}d left`, "accent");
        return badge("In force", "secondary");
      },
      sortValue: (row) => row.renewal,
    },
  ],

  observations: [
    (rows) => {
      const soon = rows.filter((r) => {
        const days = (new Date(r.renewal).getTime() - Date.now()) / DAY;
        return days >= 0 && days <= 30;
      });
      if (soon.length === 0) return null;
      const next = soon.reduce((a, b) => (a.renewal < b.renewal ? a : b));
      return {
        badge: `${Math.round((new Date(next.renewal).getTime() - Date.now()) / DAY)} days`,
        headline: `${next.policy} renews within the month`,
        detail: `${formatMoney(next.annualPremium)} due. Letting a motor policy lapse loses the accumulated no-claim bonus and requires a fresh inspection before cover restarts.`,
        tone: "attention",
      };
    },
    () => ({
      badge: "Free valuation",
      headline: "The IDV at renewal is this year's vehicle valuation",
      detail:
        "The insurer restates the insured declared value every year. Recording it is the cheapest honest valuation a private vehicle gets, and it feeds the Assets page directly.",
    }),
    () => ({
      badge: "Third party",
      headline: "Third-party cover is statutory; own-damage is not",
      detail:
        "Third-party liability is compulsory and unlimited for injury. The own-damage portion — the part the IDV governs — is optional and is what most of the premium buys.",
    }),
  ],

  empty: {
    headline: "No motor policies recorded",
    detail:
      "Add a policy to track its renewal and to pull the IDV through as a vehicle valuation on the Assets page.",
    actionLabel: "Add a policy",
  },

  notes: {
    title: "Motor cover notes",
    notes: [
      { heading: "The IDV is the claim ceiling", body: "In a total loss the insurer pays the IDV, not what the vehicle cost. Under-declaring to save premium cuts the payout by the same proportion." },
      { heading: "No-claim bonus is portable", body: "The bonus follows you, not the vehicle or the insurer, and is lost if the policy lapses for more than ninety days." },
      { heading: "PUC is separate and statutory", body: "A valid emission certificate is required independently of insurance, and insurers may decline to renew without one." },
    ],
  },
});
