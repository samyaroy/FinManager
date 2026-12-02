/**
 * Wire contract for the Super Money API.
 *
 * This is the frontend-facing contract mirrored by the FastAPI Pydantic
 * models. `npm run gen:api` can be used to inspect the service's raw OpenAPI
 * schema, but this flattened domain-oriented view is what query adapters use.
 *
 * Money crosses the wire as an exact decimal *string* plus a currency code.
 * Floats are never used: parsing into `Money` at the client boundary is what
 * keeps float arithmetic out of the app entirely.
 */

import type { Currency } from "@/money/Money";
import type { SourceKind } from "@/domain/freshness";
import type { AssetClass, Exchange, IsinStatus, LegalForm } from "@/domain/instrument";

export type MoneyDTO = {
  /** Exact decimal, e.g. "1996075.25". Never a number. */
  amount: string;
  currency: Currency;
};

export type PricedDTO = {
  price: MoneyDTO;
  source: SourceKind;
  asOf: string;
  provider?: string;
};

export type InstrumentDTO = {
  uid: string;
  name: string;
  ticker?: string;
  isin: string | null;
  isinStatus: IsinStatus;
  assetClass: AssetClass;
  legalForm: LegalForm;
  currency: Currency;
  exchange?: Exchange;
  categoryKey: string;
};

export type HoldingDTO = {
  id: string;
  instrument: InstrumentDTO;
  broker: string;
  quantity: string;
  averageCost: MoneyDTO;
  invested: MoneyDTO;
  price: PricedDTO;
  valueInr: MoneyDTO;
  valueNative: MoneyDTO;
  unrealised: MoneyDTO;
  unrealisedPct: number;
  dayChange: MoneyDTO;
  dayChangePct: number;
};

export type FxRateDTO = { currency: Currency; inrPerUnit: number; asOf: string };

export type ProviderHealthDTO = {
  provider: string;
  label: string;
  source: SourceKind;
  asOf: string;
  failedSince?: string | null;
};

export type NetWorthDTO = {
  investable: MoneyDTO;
  totalIncludingAssets: MoneyDTO;
  have: MoneyDTO;
  owe: MoneyDTO;
  invested: MoneyDTO;
  dayChange: MoneyDTO;
  dayChangePct: number;
  allTimeChange: MoneyDTO;
  allTimeChangePct: number;
  xirrPct: number | null;
  target: MoneyDTO;
  /** ISO date the target lands on at the current run rate, null if never. */
  projectedTargetDate: string | null;
  asOf: string;
};

export type TrendPointDTO = { date: string; value: MoneyDTO };

// ------------------------------------------------- price history & analytics
//
// DAILY_PRICE_HISTORY.md §4.8. Everything here is derived on request from the
// ledger and the daily closes; nothing is stored. Ratios are decimal-fraction
// strings ("0.0123" is 1.23 %), never numbers.

/** One stored close. Trading days only: no weekend rows, nothing forward-filled. */
export type DailyPriceDTO = {
  date: string;
  close: string;
  adjClose: string | null;
  currency: Currency;
  /** The provider, e.g. "YFINANCE", "AMFI", "COINGECKO", "IBJA", "DERIVED". */
  source: string;
  staleness: SourceKind;
};

/** A holding on one calendar date: quantity × the last close on or before it × FX. */
export type HoldingValuePointDTO = {
  date: string;
  quantity: string;
  close: string | null;
  /** The trade date of the close used; earlier than `date` on weekends and holidays. */
  closeDate: string | null;
  currency: Currency;
  staleness: SourceKind | null;
  fxRate: string | null;
  /** Null when there is no price or rate: never shown as zero. */
  valueInr: string | null;
  costBasisInr: string | null;
  missingPrice: boolean;
  missingFx: boolean;
  /** The close used is more than five days older than `date`. */
  stalePrice: boolean;
};

export type CategoryValueDTO = { key: string; label: string; value: MoneyDTO };

export type CategoryTrendPointDTO = {
  date: string;
  total: MoneyDTO;
  categories: CategoryValueDTO[];
};

export type AnalyticsScope = "total" | "category" | "instrument";

export type AnalyticsPointDTO = {
  date: string;
  /** Null on a date some holding in scope has no price for. */
  value: MoneyDTO | null;
  /** Money moved in (+, purchases) or out (−, sales and dividends paid out). */
  netFlow: MoneyDTO;
  dailyReturn: string | null;
  /** Growth of 1 since the start of the range; TWRR to date is growth − 1. */
  growth: string | null;
  drawdown: string | null;
  volatility30d: string | null;
  volatility90d: string | null;
};

export type AnalyticsSeriesDTO = {
  scope: AnalyticsScope;
  /** The category key or instrument uid; null for "total". */
  key: string | null;
  startDate: string;
  endDate: string;
  twrr: string | null;
  maxDrawdown: string | null;
  /** The latest annualised figures. */
  volatility30d: string | null;
  volatility90d: string | null;
  /** 365: the series has a point every calendar day. */
  daysPerYear: number;
  points: AnalyticsPointDTO[];
  warnings: string[];
};

export type IngestRunDTO = {
  id: string;
  /** e.g. "eod-in", "eod-us", "fx-daily", "snapshot-networth", "catch-up". */
  job: string;
  startedAt: string;
  finishedAt: string | null;
  /** Null while the run is still going. */
  status: "OK" | "PARTIAL" | "FAILED" | null;
  firstDate: string | null;
  lastDate: string | null;
  rowsUpserted: number;
  symbolsMissing: string[];
  warnings: string[];
  error: string | null;
};

export type AllocationEntryDTO = {
  key: string;
  label: string;
  current: MoneyDTO;
  invested: MoneyDTO;
  gain: MoneyDTO;
  gainPct: number;
  dayChange: MoneyDTO;
  xirrPct: number | null;
  targetPct: number | null;
};

export type AttentionDTO = {
  id: string;
  kind:
    | "maturing"
    | "below_floor"
    | "utilisation"
    | "dormant"
    | "ppf_window"
    | "allocation_gap";
  badge: string;
  headline: string;
  detail: string;
  /** Where clicking it goes. */
  href?: string;
};

export type AccountDTO = {
  id: string;
  institution: string;
  nickname: string;
  purpose: string;
  branch: string;
  holder: string;
  status: "active" | "dormant";
  balance: MoneyDTO;
  /** Operating accounts have a floor; accumulating accounts have a target. */
  thresholdMode: "floor" | "target";
  threshold: MoneyDTO | null;
  lastUpdated: string;
  categoryKey: string;
};

export type NewSavingsAccountInput = {
  institution: string;
  nickname: string;
  accountNumber: string | null;
  ifsc: string | null;
  branch: string;
  holder: "first" | "second" | "joint";
  purpose: string;
  thresholdMode: "none" | "floor" | "target";
  threshold: string | null;
  openingBalance: string;
  openedOn: string | null;
  balanceAsOf: string;
};

export type BalancePointDTO = { month: string; accountId: string; balance: MoneyDTO };

export type DepositDTO = {
  id: string;
  institution: string;
  type: "FD" | "RD" | "MIS" | "NSC" | "KVP";
  bookedVia: string;
  opened: string;
  matures: string;
  status: "active" | "matured" | "closed";
  principal: MoneyDTO;
  maturityValue: MoneyDTO;
  ratePct: number;
};

export type BondDTO = {
  id: string;
  issuer: string;
  scheme: string;
  isin: string | null;
  isinStatus: IsinStatus;
  units: string;
  heldVia: string;
  demat: string;
  matures: string;
  bondType: "SGB" | "NCD" | "G-Sec" | "Tax-free";
  invested: MoneyDTO;
  current: MoneyDTO;
  couponPct: number;
  frequency: PayoutFrequency;
};

export type PpfDTO = {
  id: string;
  institution: string;
  account: string;
  branch: string;
  opened: string;
  matures: string;
  balance: MoneyDTO;
  contributedThisFy: MoneyDTO;
};

export type MutualFundDTO = {
  id: string;
  fundHouse: string;
  scheme: string;
  category: string;
  folio: string;
  units: string;
  invested: MoneyDTO;
  current: MoneyDTO;
  nav: PricedDTO;
  gain: MoneyDTO;
  gainPct: number;
  xirrPct: number | null;
};

export type OtherAssetDTO = {
  id: string;
  item: string;
  type: string;
  value: MoneyDTO;
  note: string;
  lastUpdated: string;
};

export type PhysicalAssetDTO = {
  id: string;
  item: string;
  kind: "vehicle" | "jewellery";
  registration: string | null;
  acquired: string;
  /** Grams, for jewellery only. */
  weightGrams: number | null;
  method: string;
  paid: MoneyDTO;
  valueNow: MoneyDTO;
  change: MoneyDTO;
  changePct: number;
  lastUpdated: string;
};

export type PolicyDTO = {
  id: string;
  policy: string;
  number: string;
  kind: "life" | "health" | "motor";
  subtype: string;
  insurer: string;
  cover: MoneyDTO;
  annualPremium: MoneyDTO;
  renewal: string;
  nominee: string | null;
  surrenderValue: MoneyDTO | null;
  deductionSection: "80C" | "80D" | null;
};

export type CreditCardDTO = {
  id: string;
  card: string;
  variant: string;
  last4: string;
  status: "active" | "blocked";
  limit: MoneyDTO;
  utilised: MoneyDTO;
  available: MoneyDTO;
  utilisationPct: number;
  dueDate: string;
};

export type BrokerRollupDTO = {
  id: string;
  platform: string;
  type: "Broker" | "Bank" | "Exchange" | "Registrar";
  depositoryRef: string;
  positions: number;
  invested: MoneyDTO;
  current: MoneyDTO;
  pnl: MoneyDTO;
  sharePct: number;
};

export type SplitPositionDTO = {
  instrument: string;
  isin: string | null;
  legs: { broker: string; quantity: string; averageCost: MoneyDTO }[];
  blendedAverageCost: MoneyDTO;
  totalQuantity: string;
};

export type ReconciliationDTO = {
  categoryKey: string;
  label: string;
  ledger: MoneyDTO;
  sheet: MoneyDTO;
  ratio: number;
};

export type TransactionDTO = {
  id: string;
  date: string;
  kind: "buy" | "sell" | "dividend" | "interest" | "deposit" | "withdrawal" | "fee";
  instrument: string | null;
  broker: string;
  quantity: string | null;
  amount: MoneyDTO;
  note: string;
  categoryKey: string;
};

// ---------------------------------------------------------------- income mode

export type IncomeKind =
  | "salary"
  | "professional"
  | "interest"
  | "coupon"
  | "dividend"
  | "capital_gain"
  | "reimbursement"
  | "other";

export type IncomeEntryDTO = {
  id: string;
  date: string;
  source: string;
  kind: IncomeKind;
  payer: string;
  /** The column that stops a coupon being entered twice. PRODUCT.md §6.2. */
  origin: "auto" | "manual";
  gross: MoneyDTO;
  tds: MoneyDTO;
  net: MoneyDTO;
  taxable: boolean;
  tdsSection: string | null;
  note: string;
};

export type IncomeSummaryDTO = {
  fy: string;
  grossLogged: MoneyDTO;
  taxable: MoneyDTO;
  tdsDeducted: MoneyDTO;
  autoPosted: MoneyDTO;
  advanceTaxPaid: MoneyDTO;
  netOfTds: MoneyDTO;
  projectedLanding: MoneyDTO;
  byKind: { kind: IncomeKind; label: string; amount: MoneyDTO }[];
  byMonth: { month: string; label: string; amount: MoneyDTO }[];
};

export type PayoutFrequency =
  | "monthly"
  | "quarterly"
  | "half_yearly"
  | "annual"
  | "on_maturity";

export type ScheduleDTO = {
  id: string;
  instrument: string;
  basis: MoneyDTO;
  ratePct: number;
  frequency: PayoutFrequency;
  perPayment: MoneyDTO;
  postedThisFy: MoneyDTO;
  nextDue: string | null;
  remainingThisFy: number;
  taxable: boolean;
};

export type ScheduledPaymentDTO = {
  id: string;
  scheduleId: string;
  instrument: string;
  date: string;
  amount: MoneyDTO;
  taxable: boolean;
};

export type TaxSourceDTO = {
  id: string;
  source: string;
  section: string;
  projectedFy: MoneyDTO;
  treatment: string;
  tdsThreshold: MoneyDTO | null;
  tdsSoFar: MoneyDTO;
};

export type AdvanceTaxRungDTO = {
  label: string;
  date: string;
  cumulativePct: number;
  due: MoneyDTO;
  paid: MoneyDTO;
  status: "paid" | "due" | "upcoming" | "missed";
};

export type ForeignAssetDTO = {
  id: string;
  asset: string;
  country: string;
  custodian: string;
  acquired: string;
  peakValue: MoneyDTO;
  closingValue: MoneyDTO;
  incomeAccrued: MoneyDTO;
  calendarYear: number;
};

export type TaxDocumentDTO = {
  id: string;
  document: string;
  period: string;
  source: string;
  availability: string;
  status: "available" | "pending" | "filed" | "overdue";
  purpose: string;
};

// ---------------------------------------------------------------- calendar

export type CalendarEventDTO = {
  id: string;
  direction: "in" | "out";
  title: string;
  subtitle: string;
  date: string;
  amount: MoneyDTO;
  categoryKey: string;
  terms: string;
};
