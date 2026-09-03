/**
 * What an instrument *is*, kept separate from what it's worth.
 *
 * `assetClass` and `legalForm` are deliberately different axes. An SGB is a bond
 * by legal form but tracks gold; a liquid fund is a mutual fund by form but
 * behaves like cash. Collapsing the two is how a spreadsheet ends up with an
 * "Others" column nobody can explain.
 */

import type { Currency, Money } from "@/money/Money";
import type { Quantity } from "@/money/Quantity";
import type { Priced } from "./freshness";

export type AssetClass =
  | "cash"
  | "debt"
  | "equity"
  | "gold"
  | "crypto"
  | "physical"
  | "protection"
  | "liability";

export type LegalForm =
  | "savings_account"
  | "fixed_deposit"
  | "recurring_deposit"
  | "government_scheme"
  | "bond"
  | "sovereign_gold_bond"
  | "mutual_fund"
  | "listed_equity"
  | "crypto_token"
  | "vehicle"
  | "jewellery"
  | "insurance_policy"
  | "credit_card"
  | "other";

export type Exchange = "NSE" | "BSE" | "NASDAQ" | "NYSE" | "DFM" | "ADX" | "OTC";

export type Instrument = {
  /** Stable internal identifier. Present even when there is no ISIN. */
  readonly uid: string;
  readonly name: string;
  readonly ticker?: string;
  /**
   * Null when genuinely absent, which is different from unresolved: crypto and
   * savings accounts legitimately have none. `isinStatus` tells them apart.
   */
  readonly isin: string | null;
  readonly isinStatus: IsinStatus;
  readonly assetClass: AssetClass;
  readonly legalForm: LegalForm;
  readonly currency: Currency;
  readonly exchange?: Exchange;
  /** Which category page this instrument appears on. */
  readonly categoryKey: string;
};

/**
 * "unresolved" renders as a `resolve` button, never a blank cell
 * (PRODUCT.md §8). "not_applicable" renders as `—` and is not a problem.
 */
export type IsinStatus = "valid" | "unresolved" | "not_applicable" | "invalid";

export type Holding = {
  readonly id: string;
  readonly instrument: Instrument;
  readonly broker: string;
  readonly quantity: Quantity;
  /** Weighted average cost per unit, in the instrument's own currency. */
  readonly averageCost: Money;
  /** Total invested, in the instrument's own currency. */
  readonly invested: Money;
  /** Last traded price with its provenance attached. */
  readonly price: Priced<Money>;
  /** Market value in INR, converted at the dated FX rate. */
  readonly valueInr: Money;
  /** Market value in the native currency — shown muted beside the INR figure. */
  readonly valueNative: Money;
  readonly unrealised: Money;
  readonly unrealisedPct: number;
  readonly dayChange: Money;
  readonly dayChangePct: number;
};

export const ASSET_CLASS_LABEL: Record<AssetClass, string> = {
  cash: "Cash & equivalents",
  debt: "Debt",
  equity: "Equity",
  gold: "Gold",
  crypto: "Crypto",
  physical: "Physical assets",
  protection: "Protection",
  liability: "Liabilities",
};

export function displayName(instrument: Instrument): string {
  return instrument.ticker ? `${instrument.ticker} · ${instrument.name}` : instrument.name;
}
