/**
 * Income mode fixtures: the log, the generated schedules, and the tax surface.
 *
 * `origin` is the load-bearing field. Salary, reimbursements and professional
 * fees are hand-logged; interest, coupons and dividends post themselves from
 * instruments already in the portfolio. Without the tag a coupon gets entered
 * twice and both entries look legitimate (PRODUCT.md §6.2).
 */

import type {
  AdvanceTaxRungDTO,
  ForeignAssetDTO,
  IncomeEntryDTO,
  IncomeKind,
  ScheduleDTO,
  ScheduledPaymentDTO,
  TaxDocumentDTO,
  TaxSourceDTO,
} from "../schema";
import { currentFinancialYear, fyMonths } from "@/domain/financialYear";
import { daysFromNow, m } from "./helpers";

const FY = currentFinancialYear();

function entry(
  id: string,
  monthsBack: number,
  day: number,
  source: string,
  kind: IncomeKind,
  payer: string,
  origin: "auto" | "manual",
  gross: number,
  tds: number,
  taxable: boolean,
  tdsSection: string | null,
  note = "",
): IncomeEntryDTO {
  const d = new Date();
  d.setMonth(d.getMonth() - monthsBack);
  d.setDate(day);
  return {
    id,
    date: d.toISOString().slice(0, 10),
    source,
    kind,
    payer,
    origin,
    gross: m(gross),
    tds: m(tds),
    net: m(gross - tds),
    taxable,
    tdsSection,
    note,
  };
}

const salary: IncomeEntryDTO[] = Array.from({ length: 5 }, (_, i) =>
  entry(
    `inc-sal-${i}`,
    i,
    28,
    "Monthly salary",
    "salary",
    "Ideas TIH Pvt Ltd",
    "manual",
    246_000,
    48_200,
    true,
    "192",
    "Net credited to HDFC salary account",
  ),
);

const reimbursements: IncomeEntryDTO[] = [
  entry("inc-rmb-0", 0, 12, "Travel reimbursement", "reimbursement", "Ideas TIH Pvt Ltd", "manual", 18_400, 0, false, null, "Logged but not taxed"),
  entry("inc-rmb-1", 2, 9, "Internet reimbursement", "reimbursement", "Ideas TIH Pvt Ltd", "manual", 9_000, 0, false, null, "Logged but not taxed"),
];

const professional: IncomeEntryDTO[] = [
  entry("inc-prof-0", 1, 18, "Consulting retainer", "professional", "Northline Analytics", "manual", 180_000, 18_000, true, "194J", "Own TDS section, not 192"),
  entry("inc-prof-1", 3, 22, "Workshop fee", "professional", "IIM Bangalore", "manual", 60_000, 6_000, true, "194J", ""),
];

const autoPosted: IncomeEntryDTO[] = [
  entry("inc-mis-0", 0, 5, "Post Office MIS", "interest", "India Post", "auto", 5_550, 0, true, null, "Generated from the MIS schedule"),
  entry("inc-mis-1", 1, 5, "Post Office MIS", "interest", "India Post", "auto", 5_550, 0, true, null, "Generated from the MIS schedule"),
  entry("inc-mis-2", 2, 5, "Post Office MIS", "interest", "India Post", "auto", 5_550, 0, true, null, "Generated from the MIS schedule"),
  entry("inc-mis-3", 3, 5, "Post Office MIS", "interest", "India Post", "auto", 5_550, 0, true, null, "Generated from the MIS schedule"),
  entry("inc-mis-4", 4, 5, "Post Office MIS", "interest", "India Post", "auto", 5_550, 0, true, null, "Generated from the MIS schedule"),
  entry("inc-ncd-0", 1, 14, "Muthoot NCD Series III", "coupon", "Muthoot Finance", "auto", 6_562, 656, true, "193", "Quarterly coupon at 8.75%"),
  entry("inc-ncd-1", 4, 14, "Muthoot NCD Series III", "coupon", "Muthoot Finance", "auto", 6_562, 656, true, "193", "Quarterly coupon at 8.75%"),
  entry("inc-sgb-0", 2, 30, "SGB 2019-20 Series VII", "coupon", "Reserve Bank of India", "auto", 1_915, 0, true, null, "2.5% of issue price, half-yearly"),
  entry("inc-sb-0", 1, 30, "Savings interest (aggregated)", "interest", "HDFC Bank", "auto", 4_820, 0, true, null, "Quarterly credit across accounts"),
  entry("inc-div-0", 0, 20, "ITC final dividend", "dividend", "ITC Ltd", "auto", 6_150, 615, true, "194", "Posted from the holding"),
  entry("inc-div-1", 3, 11, "Reliance dividend", "dividend", "Reliance Industries", "auto", 1_800, 180, true, "194", "Posted from the holding"),
];

export const INCOME_LOG: IncomeEntryDTO[] = [
  ...salary,
  ...reimbursements,
  ...professional,
  ...autoPosted,
].sort((a, b) => b.date.localeCompare(a.date));

export const INCOME_BY_MONTH = fyMonths(FY).map((month) => {
  const amount = INCOME_LOG.filter((e) => e.date.startsWith(month.iso)).reduce(
    (sum, e) => sum + Number(e.gross.amount),
    0,
  );
  return { month: month.iso, label: month.label, amount: m(amount) };
});

// ----------------------------------------------------------- auto-schedules

export const SCHEDULES: ScheduleDTO[] = [
  { id: "sch-mis", instrument: "Post Office MIS", basis: m(900_000), ratePct: 7.4, frequency: "monthly", perPayment: m(5_550), postedThisFy: m(27_750), nextDue: daysFromNow(9), remainingThisFy: 7, taxable: true },
  { id: "sch-sgb-1", instrument: "SGB 2019-20 Series VII", basis: m(153_200), ratePct: 2.5, frequency: "half_yearly", perPayment: m(1_915), postedThisFy: m(1_915), nextDue: daysFromNow(118), remainingThisFy: 1, taxable: true },
  { id: "sch-sgb-2", instrument: "SGB 2021-22 Series IV", basis: m(121_500), ratePct: 2.5, frequency: "half_yearly", perPayment: m(1_519), postedThisFy: m(1_519), nextDue: daysFromNow(74), remainingThisFy: 1, taxable: true },
  { id: "sch-ncd", instrument: "Muthoot NCD Series III", basis: m(300_000), ratePct: 8.75, frequency: "quarterly", perPayment: m(6_562), postedThisFy: m(13_124), nextDue: daysFromNow(38), remainingThisFy: 2, taxable: true },
  { id: "sch-fd", instrument: "HDFC FD (cumulative)", basis: m(400_000), ratePct: 7.1, frequency: "on_maturity", perPayment: m(62_800), postedThisFy: m(0), nextDue: daysFromNow(34), remainingThisFy: 1, taxable: true },
  { id: "sch-ppf", instrument: "PPF — SBI", basis: m(1_243_800), ratePct: 7.1, frequency: "annual", perPayment: m(88_310), postedThisFy: m(0), nextDue: daysFromNow(211), remainingThisFy: 1, taxable: false },
  { id: "sch-sb", instrument: "Savings accounts (aggregated)", basis: m(842_030), ratePct: 2.7, frequency: "quarterly", perPayment: m(4_820), postedThisFy: m(9_640), nextDue: daysFromNow(21), remainingThisFy: 2, taxable: true },
];

/** Every scheduled credit between now and 31 March. */
export const SCHEDULED_PAYMENTS: ScheduledPaymentDTO[] = SCHEDULES.flatMap((s) => {
  const stepDays: Record<string, number> = {
    monthly: 30,
    quarterly: 91,
    half_yearly: 182,
    annual: 365,
    on_maturity: 0,
  };
  const step = stepDays[s.frequency];
  const firstDue = s.nextDue ? Math.round((new Date(s.nextDue).getTime() - Date.now()) / 86_400_000) : 0;
  return Array.from({ length: s.remainingThisFy }, (_, i) => ({
    id: `${s.id}-p${i}`,
    scheduleId: s.id,
    instrument: s.instrument,
    date: daysFromNow(firstDue + i * step),
    amount: s.perPayment,
    taxable: s.taxable,
  }));
}).sort((a, b) => a.date.localeCompare(b.date));

// ------------------------------------------------------------------ tax

export const TAX_SOURCES: TaxSourceDTO[] = [
  { id: "tax-1", source: "Salary — Ideas TIH Pvt Ltd", section: "192", projectedFy: m(2_952_000), treatment: "Slab rate, TDS at source", tdsThreshold: null, tdsSoFar: m(578_400) },
  { id: "tax-2", source: "Professional fees", section: "194J", projectedFy: m(480_000), treatment: "Slab rate; presumptive 44ADA available", tdsThreshold: m(30_000), tdsSoFar: m(24_000) },
  { id: "tax-3", source: "Interest — deposits & MIS", section: "194A", projectedFy: m(142_600), treatment: "Slab rate", tdsThreshold: m(40_000), tdsSoFar: m(0) },
  { id: "tax-4", source: "Bond coupons", section: "193", projectedFy: m(32_800), treatment: "Slab rate", tdsThreshold: m(5_000), tdsSoFar: m(1_312) },
  { id: "tax-5", source: "Dividends", section: "194", projectedFy: m(18_400), treatment: "Slab rate", tdsThreshold: m(5_000), tdsSoFar: m(795) },
  { id: "tax-6", source: "Savings interest", section: "80TTA", projectedFy: m(19_280), treatment: "₹10,000 deduction, old regime only", tdsThreshold: null, tdsSoFar: m(0) },
  { id: "tax-7", source: "US dividends", section: "Form 67", projectedFy: m(14_200), treatment: "25% withheld in the US; credit needs Form 67", tdsThreshold: null, tdsSoFar: m(3_550) },
];

export const ADVANCE_TAX: AdvanceTaxRungDTO[] = [
  { label: "15 Jun", date: `${FY.startYear}-06-15`, cumulativePct: 15, due: m(96_000), paid: m(96_000), status: "paid" },
  { label: "15 Sep", date: `${FY.startYear}-09-15`, cumulativePct: 45, due: m(288_000), paid: m(224_000), status: "due" },
  { label: "15 Dec", date: `${FY.startYear}-12-15`, cumulativePct: 75, due: m(480_000), paid: m(0), status: "upcoming" },
  { label: "15 Mar", date: `${FY.startYear + 1}-03-15`, cumulativePct: 100, due: m(640_000), paid: m(0), status: "upcoming" },
];

export const FOREIGN_ASSETS: ForeignAssetDTO[] = [
  { id: "fa-1", asset: "Apple Inc. (AAPL)", country: "United States", custodian: "DriveWealth via Vested", acquired: "2022-08-14", peakValue: m(432_100), closingValue: m(417_600), incomeAccrued: m(2_140), calendarYear: FY.startYear },
  { id: "fa-2", asset: "Microsoft Corp. (MSFT)", country: "United States", custodian: "DriveWealth via Vested", acquired: "2023-02-02", peakValue: m(538_200), closingValue: m(517_400), incomeAccrued: m(1_820), calendarYear: FY.startYear },
  { id: "fa-3", asset: "Vanguard S&P 500 ETF (VOO)", country: "United States", custodian: "DriveWealth via Vested", acquired: "2023-06-19", peakValue: m(441_800), closingValue: m(429_300), incomeAccrued: m(4_960), calendarYear: FY.startYear },
  { id: "fa-4", asset: "Alphabet Inc. (GOOGL)", country: "United States", custodian: "DriveWealth via Vested", acquired: "2024-01-08", peakValue: m(198_400), closingValue: m(187_200), incomeAccrued: m(0), calendarYear: FY.startYear },
  { id: "fa-5", asset: "Emaar Properties", country: "United Arab Emirates", custodian: "EFG Hermes", acquired: "2023-04-11", peakValue: m(224_600), closingValue: m(210_300), incomeAccrued: m(6_420), calendarYear: FY.startYear },
  { id: "fa-6", asset: "Dubai Islamic Bank", country: "United Arab Emirates", custodian: "EFG Hermes", acquired: "2023-04-11", peakValue: m(121_400), closingValue: m(114_400), incomeAccrued: m(3_180), calendarYear: FY.startYear },
];

export const TAX_DOCUMENTS: TaxDocumentDTO[] = [
  { id: "doc-1", document: "Form 16", period: FY.label, source: "Employer", availability: "15 June", status: "pending", purpose: "Salary and TDS certificate" },
  { id: "doc-2", document: "Form 26AS", period: FY.label, source: "TRACES", availability: "Continuous", status: "available", purpose: "All TDS credited against your PAN" },
  { id: "doc-3", document: "AIS / TIS", period: FY.label, source: "Income Tax portal", availability: "Continuous", status: "available", purpose: "Reported interest, dividends and trades" },
  { id: "doc-4", document: "Interest certificates", period: FY.label, source: "Banks & Post Office", availability: "April", status: "pending", purpose: "Deposit and savings interest" },
  { id: "doc-5", document: "Broker P&L statement", period: FY.label, source: "Zerodha, ICICI Direct, Vested", availability: "April", status: "pending", purpose: "Capital gains computation" },
  { id: "doc-6", document: "Form 67", period: FY.label, source: "Self-filed", availability: "Before the ITR", status: "overdue", purpose: "Foreign tax credit — forfeited if filed late" },
  { id: "doc-7", document: "Schedule FA", period: `CY${FY.startYear}`, source: "Self-prepared", availability: "With the ITR", status: "pending", purpose: "Foreign asset disclosure — calendar year" },
  { id: "doc-8", document: "ITR-2", period: FY.label, source: "Self-filed", availability: "31 July", status: "pending", purpose: "Foreign assets mean ITR-2, not ITR-1" },
];
