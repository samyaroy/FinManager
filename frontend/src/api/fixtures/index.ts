/**
 * Fixture routing table.
 *
 * Stands in for the API until it exists. `client.ts` consults this only when
 * `VITE_API_URL` is unset, so pointing the app at a real backend is a one-line
 * env change and nothing here is reachable in production.
 */

import { CALENDAR_EVENTS } from "./calendar";
import {
  ADVANCE_TAX,
  FOREIGN_ASSETS,
  INCOME_BY_MONTH,
  INCOME_LOG,
  SCHEDULED_PAYMENTS,
  SCHEDULES,
  TAX_DOCUMENTS,
  TAX_SOURCES,
} from "./income";
import {
  ACCOUNTS,
  BONDS,
  BROKER_ROLLUP,
  CREDIT_CARDS,
  DEPOSITS,
  FX_RATES,
  HOLDINGS,
  MUTUAL_FUNDS,
  OTHER_ASSETS,
  PHYSICAL_ASSETS,
  POLICIES,
  PPF,
  PROVIDER_HEALTH,
  RECONCILIATION,
  SPLIT_POSITIONS,
  TRANSACTIONS,
} from "./portfolio";
import {
  ANALYTICS_SERIES,
  CATEGORY_TREND,
  HOLDING_VALUES,
  INGEST_RUNS,
  INSTRUMENT_PRICES,
} from "./history";
import { BALANCE_HISTORY, NET_WORTH_TREND } from "./series";
import { m } from "./helpers";
import { currentFinancialYear } from "@/domain/financialYear";
import type { AllocationEntryDTO, AttentionDTO, IncomeSummaryDTO, NetWorthDTO } from "../schema";

const total = (rows: { amount: string }[]) => rows.reduce((s, r) => s + Number(r.amount), 0);

const savingsTotal = total(ACCOUNTS.map((a) => a.balance));
const depositsTotal = total(DEPOSITS.map((d) => d.principal));
const bondsTotal = total(BONDS.map((b) => b.current));
const ppfTotal = total(PPF.map((p) => p.balance));
const mfTotal = total(MUTUAL_FUNDS.map((f) => f.current));
const byCategory = (key: string) =>
  total(HOLDINGS.filter((h) => h.instrument.categoryKey === key).map((h) => h.valueInr));
const equityInTotal = byCategory("equity-indian");
const equityUsTotal = byCategory("equity-us");
const equityAeTotal = byCategory("equity-dubai");
const cryptoTotal = byCategory("crypto");
const othersTotal = total(OTHER_ASSETS.map((o) => o.value));

const physicalTotal = total(PHYSICAL_ASSETS.map((p) => p.valueNow));
const liabilitiesTotal = total(CREDIT_CARDS.map((c) => c.utilised));

const INVESTABLE =
  savingsTotal +
  depositsTotal +
  bondsTotal +
  ppfTotal +
  mfTotal +
  equityInTotal +
  equityUsTotal +
  equityAeTotal +
  cryptoTotal +
  othersTotal;

const INVESTED =
  savingsTotal +
  depositsTotal +
  total(BONDS.map((b) => b.invested)) +
  ppfTotal +
  total(MUTUAL_FUNDS.map((f) => f.invested)) +
  total(HOLDINGS.map((h) => h.invested)) +
  othersTotal;

const DAY_CHANGE = total(HOLDINGS.map((h) => h.dayChange));

const NET_WORTH: NetWorthDTO = {
  investable: m(INVESTABLE),
  totalIncludingAssets: m(INVESTABLE + physicalTotal - liabilitiesTotal),
  have: m(INVESTABLE + physicalTotal),
  owe: m(liabilitiesTotal),
  invested: m(INVESTED),
  dayChange: m(DAY_CHANGE),
  dayChangePct: (DAY_CHANGE / INVESTABLE) * 100,
  allTimeChange: m(INVESTABLE - INVESTED),
  allTimeChangePct: ((INVESTABLE - INVESTED) / INVESTED) * 100,
  xirrPct: 14.2,
  target: m(20_000_000),
  projectedTargetDate: "2031-11-01",
  asOf: new Date().toISOString(),
};

/**
 * Targets are declared here as the server would compute them. Physical and
 * protection categories carry `null`, which is what keeps them out of the drift
 * maths entirely.
 */
const ALLOCATION: AllocationEntryDTO[] = [
  { key: "savings", label: "Savings", current: m(savingsTotal), invested: m(savingsTotal), gain: m(0), gainPct: 0, dayChange: m(0), xirrPct: 2.7, targetPct: 8 },
  { key: "deposits", label: "Deposits", current: m(depositsTotal), invested: m(depositsTotal), gain: m(0), gainPct: 0, dayChange: m(0), xirrPct: 7.1, targetPct: 15 },
  { key: "bonds", label: "Bonds & SGB", current: m(bondsTotal), invested: m(total(BONDS.map((b) => b.invested))), gain: m(bondsTotal - total(BONDS.map((b) => b.invested))), gainPct: 32.7, dayChange: m(0), xirrPct: 11.4, targetPct: 9 },
  { key: "ppf", label: "PPF", current: m(ppfTotal), invested: m(ppfTotal), gain: m(0), gainPct: 0, dayChange: m(0), xirrPct: 7.1, targetPct: 10 },
  { key: "mutual-funds", label: "Mutual funds", current: m(mfTotal), invested: m(total(MUTUAL_FUNDS.map((f) => f.invested))), gain: m(mfTotal - total(MUTUAL_FUNDS.map((f) => f.invested))), gainPct: 31.3, dayChange: m(0), xirrPct: 15.6, targetPct: 28 },
  { key: "equity-indian", label: "Indian stocks", current: m(equityInTotal), invested: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "equity-indian").map((h) => h.invested))), gain: m(0), gainPct: 13.8, dayChange: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "equity-indian").map((h) => h.dayChange))), xirrPct: 13.9, targetPct: 12 },
  { key: "equity-us", label: "US stocks", current: m(equityUsTotal), invested: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "equity-us").map((h) => h.invested))), gain: m(0), gainPct: 25.6, dayChange: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "equity-us").map((h) => h.dayChange))), xirrPct: 18.2, targetPct: 8 },
  { key: "equity-dubai", label: "Dubai stocks", current: m(equityAeTotal), invested: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "equity-dubai").map((h) => h.invested))), gain: m(0), gainPct: 13.2, dayChange: m(0), xirrPct: 9.4, targetPct: 2 },
  { key: "crypto", label: "Crypto", current: m(cryptoTotal), invested: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "crypto").map((h) => h.invested))), gain: m(0), gainPct: 61.3, dayChange: m(total(HOLDINGS.filter((h) => h.instrument.categoryKey === "crypto").map((h) => h.dayChange))), xirrPct: 34.8, targetPct: 4 },
  { key: "others", label: "Others", current: m(othersTotal), invested: m(othersTotal), gain: m(0), gainPct: 0, dayChange: m(0), xirrPct: null, targetPct: 4 },
  { key: "vehicles", label: "Vehicles", current: m(total(PHYSICAL_ASSETS.filter((p) => p.kind === "vehicle").map((p) => p.valueNow))), invested: m(total(PHYSICAL_ASSETS.filter((p) => p.kind === "vehicle").map((p) => p.paid))), gain: m(-420_000), gainPct: -39.8, dayChange: m(0), xirrPct: null, targetPct: null },
  { key: "jewellery", label: "Jewellery", current: m(total(PHYSICAL_ASSETS.filter((p) => p.kind === "jewellery").map((p) => p.valueNow))), invested: m(total(PHYSICAL_ASSETS.filter((p) => p.kind === "jewellery").map((p) => p.paid))), gain: m(327_200), gainPct: 62.1, dayChange: m(0), xirrPct: null, targetPct: null },
];

const ATTENTION: AttentionDTO[] = [
  {
    id: "att-1",
    kind: "maturing",
    badge: "34 days",
    headline: "HDFC fixed deposit matures",
    detail: "₹4,62,800 lands on maturity at 7.1%. Nothing is set to roll it over.",
    href: "/networth/category/deposits",
  },
  {
    id: "att-2",
    kind: "maturing",
    badge: "2 matured",
    headline: "Two deposits have already matured",
    detail: "Bajaj Finance and a Post Office NSC, ₹3,69,700 together, still showing as matured rather than reinvested.",
    href: "/networth/category/deposits",
  },
  {
    id: "att-3",
    kind: "below_floor",
    badge: "Below floor",
    headline: "SBI household joint is under its floor",
    detail: "₹96,850 against a ₹1,20,000 floor — short by ₹23,150.",
    href: "/networth/category/savings",
  },
  {
    id: "att-4",
    kind: "utilisation",
    badge: "35.8%",
    headline: "HDFC Regalia utilisation is above 30%",
    detail: "₹2,14,800 drawn on a ₹6,00,000 limit. Utilisation above 30% shows on the credit report.",
    href: "/networth/category/credit-cards",
  },
  {
    id: "att-5",
    kind: "dormant",
    badge: "Dormant",
    headline: "Kotak old salary account has not moved in 214 days",
    detail: "₹14,180 sitting in an account no longer credited. Banks classify accounts dormant after twelve months.",
    href: "/networth/category/savings",
  },
  {
    id: "att-6",
    kind: "ppf_window",
    badge: "₹90,000 left",
    headline: "PPF contribution window is open",
    detail: "₹60,000 of the ₹1.5L ceiling used this FY. Deposits before 5 April earn a full year of interest.",
    href: "/networth/category/ppf",
  },
  largestGapItem(),
];

/**
 * Computed from the same allocation rows the drift chart draws, so the rail and
 * the chart cannot disagree about which sleeve is furthest from target.
 */
function largestGapItem(): AttentionDTO {
  const targeted = ALLOCATION.filter((a) => a.targetPct !== null);
  const total = targeted.reduce((sum, a) => sum + Number(a.current.amount), 0);
  const withDrift = targeted.map((a) => {
    const actualPct = (Number(a.current.amount) / total) * 100;
    return { ...a, actualPct, drift: actualPct - (a.targetPct as number) };
  });
  const worst = withDrift.reduce((a, b) => (Math.abs(b.drift) > Math.abs(a.drift) ? b : a));
  const rupees = Math.abs((worst.drift / 100) * total);
  const over = worst.drift > 0;
  return {
    id: "att-7",
    kind: "allocation_gap",
    badge: "Largest gap",
    headline: `${worst.label} ${over ? "is over" : "is under"} target`,
    detail: `${worst.actualPct.toFixed(1)}% against a ${worst.targetPct}% target — about ${compactRupees(rupees)} ${over ? "above" : "short of"} the intended weight.`,
  };
}

function compactRupees(rupees: number): string {
  if (rupees >= 10_000_000) return `₹${(rupees / 10_000_000).toFixed(2).replace(/\.?0+$/, "")}Cr`;
  if (rupees >= 100_000) return `₹${(rupees / 100_000).toFixed(2).replace(/\.?0+$/, "")}L`;
  return `₹${Math.round(rupees).toLocaleString("en-IN")}`;
}

const FY = currentFinancialYear();
const grossLogged = total(INCOME_LOG.map((e) => e.gross));
const tdsTotal = total(INCOME_LOG.map((e) => e.tds));
const taxableTotal = total(INCOME_LOG.filter((e) => e.taxable).map((e) => e.gross));
const autoTotal = total(INCOME_LOG.filter((e) => e.origin === "auto").map((e) => e.gross));

const INCOME_SUMMARY: IncomeSummaryDTO = {
  fy: FY.label,
  grossLogged: m(grossLogged),
  taxable: m(taxableTotal),
  tdsDeducted: m(tdsTotal),
  autoPosted: m(autoTotal),
  advanceTaxPaid: m(total(ADVANCE_TAX.map((r) => r.paid))),
  netOfTds: m(grossLogged - tdsTotal),
  projectedLanding: m(grossLogged * 2.4),
  byKind: (
    [
      ["salary", "Salary"],
      ["professional", "Professional"],
      ["interest", "Interest"],
      ["coupon", "Coupons"],
      ["dividend", "Dividends"],
      ["reimbursement", "Reimbursements"],
    ] as const
  ).map(([kind, label]) => ({
    kind,
    label,
    amount: m(total(INCOME_LOG.filter((e) => e.kind === kind).map((e) => e.gross))),
  })),
  byMonth: INCOME_BY_MONTH,
};

/** path → payload. Query strings are stripped before lookup. */
export const FIXTURES: Record<string, unknown> = {
  "/v1/networth": NET_WORTH,
  "/v1/networth/trend": NET_WORTH_TREND,
  "/v1/networth/trend/categories": CATEGORY_TREND,
  "/v1/analytics/series": ANALYTICS_SERIES,
  "/v1/ingest/runs": INGEST_RUNS,
  ...INSTRUMENT_PRICES,
  ...HOLDING_VALUES,
  "/v1/networth/allocation": ALLOCATION,
  "/v1/networth/attention": ATTENTION,
  "/v1/providers/health": PROVIDER_HEALTH,
  "/v1/fx/rates": FX_RATES,
  "/v1/holdings": HOLDINGS,
  "/v1/brokers/rollup": BROKER_ROLLUP,
  "/v1/brokers/split-positions": SPLIT_POSITIONS,
  "/v1/brokers/reconciliation": RECONCILIATION,
  "/v1/accounts": ACCOUNTS,
  "/v1/balances/history": BALANCE_HISTORY,
  "/v1/deposits": DEPOSITS,
  "/v1/bonds": BONDS,
  "/v1/ppf": PPF,
  "/v1/mutual-funds": MUTUAL_FUNDS,
  "/v1/other-assets": OTHER_ASSETS,
  "/v1/physical-assets": PHYSICAL_ASSETS,
  "/v1/policies": POLICIES,
  "/v1/credit-cards": CREDIT_CARDS,
  "/v1/transactions": TRANSACTIONS,
  "/v1/calendar": CALENDAR_EVENTS,
  "/v1/income/log": INCOME_LOG,
  "/v1/income/summary": INCOME_SUMMARY,
  "/v1/schedules": SCHEDULES,
  "/v1/schedules/payments": SCHEDULED_PAYMENTS,
  "/v1/tax/sources": TAX_SOURCES,
  "/v1/tax/advance": ADVANCE_TAX,
  "/v1/tax/foreign-assets": FOREIGN_ASSETS,
  "/v1/tax/documents": TAX_DOCUMENTS,
};
