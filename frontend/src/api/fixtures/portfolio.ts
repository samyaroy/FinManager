/**
 * The seed portfolio: an Indian household balance sheet spread across banks,
 * brokers, government schemes, two foreign markets and an exchange.
 */

import type {
  AccountDTO,
  BondDTO,
  BrokerRollupDTO,
  CreditCardDTO,
  DepositDTO,
  FxRateDTO,
  HoldingDTO,
  MutualFundDTO,
  OtherAssetDTO,
  PhysicalAssetDTO,
  PolicyDTO,
  PpfDTO,
  ProviderHealthDTO,
  ReconciliationDTO,
  SplitPositionDTO,
  TransactionDTO,
} from "../schema";
import { daysAgo, daysFromNow, m, minutesAgo, priceOf } from "./helpers";

export const FX_RATES: FxRateDTO[] = [
  { currency: "INR", inrPerUnit: 1, asOf: daysAgo(1) },
  { currency: "USD", inrPerUnit: 88.42, asOf: daysAgo(1) },
  { currency: "AED", inrPerUnit: 24.07, asOf: daysAgo(1) },
];

export const PROVIDER_HEALTH: ProviderHealthDTO[] = [
  { provider: "coingecko", label: "Crypto", source: "LIVE", asOf: minutesAgo(0.23) },
  { provider: "yfinance", label: "NSE & NASDAQ", source: "DELAYED", asOf: minutesAgo(15) },
  { provider: "amfi", label: "AMFI NAV", source: "EOD", asOf: daysAgo(1) },
  { provider: "manual", label: "Savings, FDs, DFM", source: "MANUAL", asOf: daysAgo(6) },
  {
    provider: "frankfurter",
    label: "FX",
    source: "EOD",
    asOf: daysAgo(1),
  },
];

// ------------------------------------------------------------------ savings

export const ACCOUNTS: AccountDTO[] = [
  {
    id: "acc-hdfc-sal",
    institution: "HDFC Bank",
    nickname: "Salary account",
    purpose: "Salary credit and monthly spends",
    branch: "Koramangala, Bengaluru",
    holder: "Single",
    status: "active",
    balance: m(612_400),
    thresholdMode: "floor",
    threshold: m(150_000),
    lastUpdated: daysAgo(6),
    categoryKey: "savings",
  },
  {
    id: "acc-sbi-joint",
    institution: "State Bank of India",
    nickname: "Household joint",
    purpose: "Rent, utilities, standing instructions",
    branch: "Jayanagar, Bengaluru",
    holder: "Joint",
    status: "active",
    balance: m(96_850),
    thresholdMode: "floor",
    threshold: m(120_000),
    lastUpdated: daysAgo(6),
    categoryKey: "savings",
  },
  {
    id: "acc-icici-emg",
    institution: "ICICI Bank",
    nickname: "Emergency fund",
    purpose: "Six months of expenses, untouched",
    branch: "Indiranagar, Bengaluru",
    holder: "Single",
    status: "active",
    balance: m(118_600),
    thresholdMode: "target",
    threshold: m(480_000),
    lastUpdated: daysAgo(6),
    categoryKey: "savings",
  },
  {
    id: "acc-kotak-old",
    institution: "Kotak Mahindra",
    nickname: "Old salary account",
    purpose: "Previous employer, no longer credited",
    branch: "Pune Camp",
    holder: "Single",
    status: "dormant",
    balance: m(14_180),
    thresholdMode: "floor",
    threshold: null,
    lastUpdated: daysAgo(214),
    categoryKey: "savings",
  },
];

// ----------------------------------------------------------------- deposits

export const DEPOSITS: DepositDTO[] = [
  {
    id: "dep-1",
    institution: "HDFC Bank",
    type: "FD",
    bookedVia: "NetBanking",
    opened: "2023-07-18",
    matures: daysFromNow(34),
    status: "active",
    principal: m(400_000),
    maturityValue: m(462_800),
    ratePct: 7.1,
  },
  {
    id: "dep-2",
    institution: "State Bank of India",
    type: "FD",
    bookedVia: "Branch",
    opened: "2022-11-02",
    matures: daysFromNow(71),
    status: "active",
    principal: m(300_000),
    maturityValue: m(354_600),
    ratePct: 6.8,
  },
  {
    id: "dep-3",
    institution: "Post Office",
    type: "MIS",
    bookedVia: "Branch",
    opened: "2023-01-25",
    matures: daysFromNow(512),
    status: "active",
    principal: m(900_000),
    maturityValue: m(900_000),
    ratePct: 7.4,
  },
  {
    id: "dep-4",
    institution: "ICICI Bank",
    type: "RD",
    bookedVia: "Mobile app",
    opened: "2024-04-10",
    matures: daysFromNow(219),
    status: "active",
    principal: m(180_000),
    maturityValue: m(198_400),
    ratePct: 6.5,
  },
  {
    id: "dep-5",
    institution: "Bajaj Finance",
    type: "FD",
    bookedVia: "Agent",
    opened: "2021-09-14",
    matures: daysFromNow(-118),
    status: "matured",
    principal: m(150_000),
    maturityValue: m(196_500),
    ratePct: 8.05,
  },
  {
    id: "dep-6",
    institution: "Post Office",
    type: "NSC",
    bookedVia: "Branch",
    opened: "2021-03-30",
    matures: daysFromNow(-46),
    status: "matured",
    principal: m(120_000),
    maturityValue: m(173_200),
    ratePct: 6.8,
  },
];

// -------------------------------------------------------------------- bonds

export const BONDS: BondDTO[] = [
  {
    id: "bond-sgb-1",
    issuer: "Reserve Bank of India",
    scheme: "SGB 2019-20 Series VII",
    isin: "IN0020190109",
    isinStatus: "valid",
    units: "40",
    heldVia: "Zerodha",
    demat: "1208160012345678",
    matures: daysFromNow(287),
    bondType: "SGB",
    invested: m(153_200),
    current: m(298_640),
    couponPct: 2.5,
    frequency: "half_yearly",
  },
  {
    id: "bond-sgb-2",
    issuer: "Reserve Bank of India",
    scheme: "SGB 2021-22 Series IV",
    isin: "IN0020210459",
    isinStatus: "valid",
    units: "25",
    heldVia: "Zerodha",
    demat: "1208160012345678",
    matures: daysFromNow(1_842),
    bondType: "SGB",
    invested: m(121_500),
    current: m(186_650),
    couponPct: 2.5,
    frequency: "half_yearly",
  },
  {
    id: "bond-ncd-1",
    issuer: "Muthoot Finance",
    scheme: "Muthoot NCD Series III 8.75%",
    isin: "INE414G07EU8",
    isinStatus: "valid",
    units: "300",
    heldVia: "ICICI Direct",
    demat: "IN30012345678901",
    matures: daysFromNow(408),
    bondType: "NCD",
    invested: m(300_000),
    current: m(312_400),
    couponPct: 8.75,
    frequency: "quarterly",
  },
  {
    id: "bond-taxfree-1",
    issuer: "NHAI",
    scheme: "NHAI Tax-free 2014 8.20%",
    isin: null,
    isinStatus: "unresolved",
    units: "150",
    heldVia: "ICICI Direct",
    demat: "IN30012345678901",
    matures: daysFromNow(1_120),
    bondType: "Tax-free",
    invested: m(150_000),
    current: m(163_800),
    couponPct: 8.2,
    frequency: "annual",
  },
];

// ---------------------------------------------------------------------- PPF

export const PPF: PpfDTO[] = [
  {
    id: "ppf-1",
    institution: "State Bank of India",
    account: "3021xxxx4417",
    branch: "Jayanagar, Bengaluru",
    opened: "2016-07-22",
    matures: "2031-03-31",
    balance: m(1_243_800),
    contributedThisFy: m(60_000),
  },
];

// ----------------------------------------------------------- mutual funds

export const MUTUAL_FUNDS: MutualFundDTO[] = [
  {
    id: "mf-1",
    fundHouse: "UTI",
    scheme: "UTI Nifty 50 Index Fund — Direct Growth",
    category: "Index",
    folio: "5109xxxx21",
    units: "18240.118",
    invested: m(780_000),
    current: m(1_042_600),
    nav: priceOf(57.16, "EOD", daysAgo(1), "AMFI"),
    gain: m(262_600),
    gainPct: 33.67,
    xirrPct: 16.4,
  },
  {
    id: "mf-2",
    fundHouse: "HDFC",
    scheme: "HDFC Index Fund Nifty 50 Plan — Direct Growth",
    category: "Index",
    folio: "1174xxxx08",
    units: "3811.402",
    invested: m(420_000),
    current: m(548_900),
    nav: priceOf(144.02, "EOD", daysAgo(1), "AMFI"),
    gain: m(128_900),
    gainPct: 30.69,
    xirrPct: 15.1,
  },
  {
    id: "mf-3",
    fundHouse: "Parag Parikh",
    scheme: "Parag Parikh Flexi Cap — Direct Growth",
    category: "Flexi cap",
    folio: "9902xxxx77",
    units: "9114.226",
    invested: m(640_000),
    current: m(921_400),
    nav: priceOf(101.09, "EOD", daysAgo(1), "AMFI"),
    gain: m(281_400),
    gainPct: 43.97,
    xirrPct: 19.8,
  },
  {
    id: "mf-4",
    fundHouse: "Mirae Asset",
    scheme: "Mirae Asset Large Cap — Direct Growth",
    category: "Large cap",
    folio: "7781xxxx35",
    units: "4402.870",
    invested: m(360_000),
    current: m(414_200),
    nav: priceOf(94.07, "EOD", daysAgo(1), "AMFI"),
    gain: m(54_200),
    gainPct: 15.06,
    xirrPct: 9.2,
  },
  {
    id: "mf-5",
    fundHouse: "ICICI Prudential",
    scheme: "ICICI Pru Liquid Fund — Direct Growth",
    category: "Liquid",
    folio: "3320xxxx14",
    units: "526.918",
    invested: m(180_000),
    current: m(192_900),
    nav: priceOf(366.08, "EOD", daysAgo(1), "AMFI"),
    gain: m(12_900),
    gainPct: 7.17,
    xirrPct: 6.9,
  },
];

// ----------------------------------------------------------------- equities

function holding(
  id: string,
  categoryKey: string,
  name: string,
  ticker: string,
  isin: string | null,
  isinStatus: "valid" | "unresolved" | "not_applicable",
  broker: string,
  quantity: string,
  avgCost: number,
  price: number,
  currency: "INR" | "USD" | "AED",
  source: "DELAYED" | "MANUAL" | "LIVE",
  provider: string,
  asOf: string,
  exchange: HoldingDTO["instrument"]["exchange"],
  dayChangePct: number,
): HoldingDTO {
  const qty = Number(quantity);
  const investedNative = avgCost * qty;
  const valueNative = price * qty;
  const rate = currency === "USD" ? 88.42 : currency === "AED" ? 24.07 : 1;
  const unrealisedNative = valueNative - investedNative;
  return {
    id,
    instrument: {
      uid: id,
      name,
      ticker,
      isin,
      isinStatus,
      assetClass: categoryKey === "crypto" ? "crypto" : "equity",
      legalForm: categoryKey === "crypto" ? "crypto_token" : "listed_equity",
      currency,
      exchange,
      categoryKey,
    },
    broker,
    quantity,
    averageCost: m(avgCost, currency),
    invested: m(investedNative * rate),
    price: priceOf(price, source, asOf, provider, currency),
    valueInr: m(valueNative * rate),
    valueNative: m(valueNative, currency),
    unrealised: m(unrealisedNative * rate),
    unrealisedPct: investedNative === 0 ? 0 : (unrealisedNative / investedNative) * 100,
    dayChange: m(((valueNative * dayChangePct) / 100) * rate),
    dayChangePct,
  };
}

const DELAYED_AT = minutesAgo(15);
const LIVE_AT = minutesAgo(0.23);
const MANUAL_AT = daysAgo(6);

export const HOLDINGS: HoldingDTO[] = [
  // ---- Indian equities
  holding("eq-in-1", "equity-indian", "Reliance Industries", "RELIANCE", "INE002A01018", "valid", "Zerodha", "180", 2_412.5, 2_886.4, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", 0.82),
  holding("eq-in-2", "equity-indian", "HDFC Bank", "HDFCBANK", "INE040A01034", "valid", "Zerodha", "220", 1_486.2, 1_662.9, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", -0.34),
  holding("eq-in-3", "equity-indian", "Infosys", "INFY", "INE009A01021", "valid", "ICICI Direct", "160", 1_402.8, 1_538.2, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", 1.14),
  holding("eq-in-4", "equity-indian", "Tata Consultancy Services", "TCS", "INE467B01029", "valid", "Zerodha", "60", 3_612.0, 3_402.5, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", -0.61),
  holding("eq-in-5", "equity-indian", "ITC", "ITC", "INE154A01025", "valid", "ICICI Direct", "400", 384.6, 412.8, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", 0.22),
  holding("eq-in-6", "equity-indian", "Bharat Electronics", "BEL", null, "unresolved", "Zerodha", "300", 188.4, 274.6, "INR", "DELAYED", "NSE", DELAYED_AT, "NSE", 1.98),

  // ---- US equities
  holding("eq-us-1", "equity-us", "Apple Inc.", "AAPL", "US0378331005", "valid", "Vested", "22", 168.4, 214.72, "USD", "DELAYED", "NASDAQ", DELAYED_AT, "NASDAQ", 0.44),
  holding("eq-us-2", "equity-us", "Microsoft Corp.", "MSFT", "US5949181045", "valid", "Vested", "14", 342.1, 418.06, "USD", "DELAYED", "NASDAQ", DELAYED_AT, "NASDAQ", -0.28),
  holding("eq-us-3", "equity-us", "Vanguard S&P 500 ETF", "VOO", "US9229087690", "valid", "Vested", "9.482113", 402.6, 512.18, "USD", "DELAYED", "NYSE", DELAYED_AT, "NYSE", 0.31),
  holding("eq-us-4", "equity-us", "Alphabet Inc. Class A", "GOOGL", "US02079K3059", "valid", "Vested", "12", 138.9, 176.44, "USD", "DELAYED", "NASDAQ", DELAYED_AT, "NASDAQ", 0.77),

  // ---- Dubai equities — no usable free feed, so these are hand-typed
  holding("eq-ae-1", "equity-dubai", "Emaar Properties", "EMAAR", "AEE000201011", "valid", "EFG Hermes", "1200", 6.42, 7.28, "AED", "MANUAL", "DFM", MANUAL_AT, "DFM", 0),
  holding("eq-ae-2", "equity-dubai", "Dubai Islamic Bank", "DIB", "AEDFXA0S3001", "valid", "EFG Hermes", "800", 5.18, 5.94, "AED", "MANUAL", "DFM", MANUAL_AT, "DFM", 0),

  // ---- Crypto — the only genuinely live feed
  holding("cx-1", "crypto", "Bitcoin", "BTC", null, "not_applicable", "CoinDCX", "0.04182600", 3_940_000, 5_412_000, "INR", "LIVE", "CoinGecko", LIVE_AT, "OTC", 1.62),
  holding("cx-2", "crypto", "Ethereum", "ETH", null, "not_applicable", "CoinDCX", "0.86420000", 214_000, 292_400, "INR", "LIVE", "CoinGecko", LIVE_AT, "OTC", 2.14),
  holding("cx-3", "crypto", "Solana", "SOL", null, "not_applicable", "CoinDCX", "12.40000000", 9_820, 14_680, "INR", "LIVE", "CoinGecko", LIVE_AT, "OTC", -1.08),
];

// -------------------------------------------------------------------- other

export const OTHER_ASSETS: OtherAssetDTO[] = [
  {
    id: "oth-1",
    item: "EPF accumulated balance",
    type: "Retirement",
    value: m(842_000),
    note: "Passbook figure; updated after each annual statement.",
    lastUpdated: daysAgo(94),
  },
  {
    id: "oth-2",
    item: "Employer RSU vested (unsold)",
    type: "Equity",
    value: m(318_400),
    note: "Vested but not yet transferred to a broker account.",
    lastUpdated: daysAgo(31),
  },
];

// ---------------------------------------------------------- physical assets

export const PHYSICAL_ASSETS: PhysicalAssetDTO[] = [
  {
    id: "veh-1",
    item: "Maruti Suzuki Baleno Zeta",
    kind: "vehicle",
    registration: "KA 05 MJ 8842",
    acquired: "2021-11-08",
    weightGrams: null,
    method: "Insurance IDV at last renewal",
    paid: m(842_000),
    valueNow: m(468_000),
    change: m(-374_000),
    changePct: -44.42,
    lastUpdated: daysAgo(118),
  },
  {
    id: "veh-2",
    item: "Royal Enfield Classic 350",
    kind: "vehicle",
    registration: "KA 03 NC 1174",
    acquired: "2024-02-19",
    weightGrams: null,
    method: "Insurance IDV at last renewal",
    paid: m(214_000),
    valueNow: m(168_000),
    change: m(-46_000),
    changePct: -21.5,
    lastUpdated: daysAgo(62),
  },
  {
    id: "jew-1",
    item: "Gold bangles (22k)",
    kind: "jewellery",
    registration: null,
    acquired: "2018-05-12",
    weightGrams: 64,
    method: "Weight × spot, less 8% making",
    paid: m(198_000),
    valueNow: m(412_800),
    change: m(214_800),
    changePct: 108.48,
    lastUpdated: daysAgo(1),
  },
  {
    id: "jew-2",
    item: "Gold chain and coins (24k)",
    kind: "jewellery",
    registration: null,
    acquired: "2020-10-30",
    weightGrams: 42,
    method: "Weight × spot",
    paid: m(184_000),
    valueNow: m(296_400),
    change: m(112_400),
    changePct: 61.09,
    lastUpdated: daysAgo(1),
  },
  {
    id: "jew-3",
    item: "Diamond ring",
    kind: "jewellery",
    registration: null,
    acquired: "2022-01-14",
    weightGrams: 6,
    method: "Purchase invoice, unrevalued",
    paid: m(146_000),
    valueNow: m(146_000),
    change: m(0),
    changePct: 0,
    lastUpdated: daysAgo(1),
  },
];

// -------------------------------------------------------------------- cover

export const POLICIES: PolicyDTO[] = [
  {
    id: "pol-life-1",
    policy: "HDFC Life Click 2 Protect Super",
    number: "HL-2019-xxxx-4471",
    kind: "life",
    subtype: "Term",
    insurer: "HDFC Life",
    cover: m(15_000_000),
    annualPremium: m(18_400),
    renewal: daysFromNow(112),
    nominee: "Spouse",
    surrenderValue: null,
    deductionSection: "80C",
  },
  {
    id: "pol-life-2",
    policy: "LIC Jeevan Anand",
    number: "LIC-2014-xxxx-9082",
    kind: "life",
    subtype: "Endowment",
    insurer: "LIC of India",
    cover: m(1_000_000),
    annualPremium: m(48_600),
    renewal: daysFromNow(41),
    nominee: null,
    surrenderValue: m(316_400),
    deductionSection: "80C",
  },
  {
    id: "pol-health-1",
    policy: "Star Health Family Optima",
    number: "SH-2022-xxxx-1140",
    kind: "health",
    subtype: "Family floater",
    insurer: "Star Health",
    cover: m(1_000_000),
    annualPremium: m(28_900),
    renewal: daysFromNow(58),
    nominee: "Spouse",
    surrenderValue: null,
    deductionSection: "80D",
  },
  {
    id: "pol-health-2",
    policy: "Employer group mediclaim",
    number: "GRP-xxxx-0021",
    kind: "health",
    subtype: "Group",
    insurer: "ICICI Lombard",
    cover: m(500_000),
    annualPremium: m(0),
    renewal: daysFromNow(203),
    nominee: "Spouse",
    surrenderValue: null,
    deductionSection: null,
  },
  {
    id: "pol-motor-1",
    policy: "Baleno comprehensive",
    number: "MOT-xxxx-8842",
    kind: "motor",
    subtype: "Comprehensive",
    insurer: "Bajaj Allianz",
    cover: m(468_000),
    annualPremium: m(14_200),
    renewal: daysFromNow(23),
    nominee: null,
    surrenderValue: null,
    deductionSection: null,
  },
  {
    id: "pol-motor-2",
    policy: "Classic 350 comprehensive",
    number: "MOT-xxxx-1174",
    kind: "motor",
    subtype: "Comprehensive",
    insurer: "Acko",
    cover: m(168_000),
    annualPremium: m(4_800),
    renewal: daysFromNow(167),
    nominee: null,
    surrenderValue: null,
    deductionSection: null,
  },
];

// -------------------------------------------------------------- liabilities

export const CREDIT_CARDS: CreditCardDTO[] = [
  {
    id: "cc-1",
    card: "HDFC Regalia Gold",
    variant: "Visa Signature",
    last4: "4417",
    status: "active",
    limit: m(600_000),
    utilised: m(214_800),
    available: m(385_200),
    utilisationPct: 35.8,
    dueDate: daysFromNow(11),
  },
  {
    id: "cc-2",
    card: "Amex Membership Rewards",
    variant: "Charge card",
    last4: "1008",
    status: "active",
    limit: m(300_000),
    utilised: m(41_200),
    available: m(258_800),
    utilisationPct: 13.73,
    dueDate: daysFromNow(19),
  },
  {
    id: "cc-3",
    card: "ICICI Amazon Pay",
    variant: "Visa Platinum",
    last4: "9021",
    status: "active",
    limit: m(200_000),
    utilised: m(18_400),
    available: m(181_600),
    utilisationPct: 9.2,
    dueDate: daysFromNow(6),
  },
];

// ------------------------------------------------------------------ brokers

export const BROKER_ROLLUP: BrokerRollupDTO[] = [
  { id: "br-1", platform: "Zerodha", type: "Broker", depositoryRef: "CDSL 1208160012345678", positions: 7, invested: m(1_654_600), current: m(2_218_400), pnl: m(563_800), sharePct: 38.4 },
  { id: "br-2", platform: "ICICI Direct", type: "Broker", depositoryRef: "NSDL IN30012345678901", positions: 4, invested: m(1_012_400), current: m(1_148_600), pnl: m(136_200), sharePct: 19.9 },
  { id: "br-3", platform: "Vested", type: "Broker", depositoryRef: "DriveWealth ****2210", positions: 4, invested: m(1_284_100), current: m(1_612_800), pnl: m(328_700), sharePct: 27.9 },
  { id: "br-4", platform: "CoinDCX", type: "Exchange", depositoryRef: "Custodial wallet", positions: 3, invested: m(212_400), current: m(342_600), pnl: m(130_200), sharePct: 5.9 },
  { id: "br-5", platform: "EFG Hermes", type: "Broker", depositoryRef: "DFM ****0084", positions: 2, invested: m(287_100), current: m(324_900), pnl: m(37_800), sharePct: 5.6 },
  { id: "br-6", platform: "CAMS / KFintech", type: "Registrar", depositoryRef: "Folio-held, no demat", positions: 5, invested: m(2_380_000), current: m(3_120_000), pnl: m(740_000), sharePct: 2.3 },
];

export const SPLIT_POSITIONS: SplitPositionDTO[] = [
  {
    instrument: "Reliance Industries",
    isin: "INE002A01018",
    legs: [
      { broker: "Zerodha", quantity: "180", averageCost: m(2_412.5) },
      { broker: "ICICI Direct", quantity: "45", averageCost: m(2_868.0) },
    ],
    blendedAverageCost: m(2_503.5),
    totalQuantity: "225",
  },
  {
    instrument: "Infosys",
    isin: "INE009A01021",
    legs: [
      { broker: "ICICI Direct", quantity: "160", averageCost: m(1_402.8) },
      { broker: "Zerodha", quantity: "40", averageCost: m(1_612.4) },
    ],
    blendedAverageCost: m(1_444.7),
    totalQuantity: "200",
  },
];

export const RECONCILIATION: ReconciliationDTO[] = [
  { categoryKey: "savings", label: "Savings", ledger: m(842_030), sheet: m(842_030), ratio: 1 },
  { categoryKey: "deposits", label: "Deposits", ledger: m(2_285_500), sheet: m(2_285_500), ratio: 1 },
  { categoryKey: "bonds", label: "Bonds & SGB", ledger: m(961_490), sheet: m(918_200), ratio: 1.047 },
  { categoryKey: "mutual-funds", label: "Mutual funds", ledger: m(3_120_000), sheet: m(3_120_000), ratio: 1 },
  { categoryKey: "equity-indian", label: "Indian stocks", ledger: m(1_486_300), sheet: m(1_402_800), ratio: 1.06 },
  { categoryKey: "crypto", label: "Crypto", ledger: m(342_600), sheet: m(212_400), ratio: 1.613 },
];

export const TRANSACTIONS: TransactionDTO[] = [
  { id: "tx-1", date: daysFromNow(-3), kind: "buy", instrument: "RELIANCE", broker: "Zerodha", quantity: "20", amount: m(-57_728), note: "SIP top-up", categoryKey: "equity-indian" },
  { id: "tx-2", date: daysFromNow(-8), kind: "dividend", instrument: "ITC", broker: "ICICI Direct", quantity: null, amount: m(6_150), note: "Final dividend FY25", categoryKey: "equity-indian" },
  { id: "tx-3", date: daysFromNow(-12), kind: "buy", instrument: "Parag Parikh Flexi Cap", broker: "CAMS", quantity: "245.118", amount: m(-25_000), note: "Monthly SIP", categoryKey: "mutual-funds" },
  { id: "tx-4", date: daysFromNow(-16), kind: "interest", instrument: "Post Office MIS", broker: "Post Office", quantity: null, amount: m(5_550), note: "Monthly interest", categoryKey: "deposits" },
  { id: "tx-5", date: daysFromNow(-21), kind: "buy", instrument: "AAPL", broker: "Vested", quantity: "2", amount: m(-37_968), note: "LRS remittance", categoryKey: "equity-us" },
  { id: "tx-6", date: daysFromNow(-27), kind: "sell", instrument: "TCS", broker: "Zerodha", quantity: "10", amount: m(34_025), note: "Trimmed on rebalance", categoryKey: "equity-indian" },
  { id: "tx-7", date: daysFromNow(-34), kind: "deposit", instrument: null, broker: "HDFC Bank", quantity: null, amount: m(-400_000), note: "FD booked at 7.1%", categoryKey: "deposits" },
  { id: "tx-8", date: daysFromNow(-41), kind: "buy", instrument: "BTC", broker: "CoinDCX", quantity: "0.00420000", amount: m(-22_400), note: "Monthly buy", categoryKey: "crypto" },
];
