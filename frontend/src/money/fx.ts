/**
 * Currency conversion at a *dated* rate.
 *
 * The sheet converted three currencies by hand; this converts at a rate that
 * carries the date it was quoted, so a foreign holding's INR value can always
 * say which rate produced it (PRODUCT.md §1).
 */

import { money, multiply, toDecimalString, type Currency, type Money } from "./Money";

export type FxRate = {
  /** How many INR one unit of `currency` buys. */
  readonly currency: Currency;
  readonly inrPerUnit: number;
  /** ISO timestamp the rate was quoted at. */
  readonly asOf: string;
};

export type FxRates = Readonly<Record<Currency, FxRate>>;

/**
 * Convert into `target`. Only INR is a supported target — every cross rate we
 * hold is quoted against it, and inventing a USD→AED cross would be a number
 * nobody quoted.
 */
export function convert(value: Money, target: "INR", rates: FxRates): Money {
  if (value.currency === target) return value;
  const rate = rates[value.currency];
  if (!rate) {
    throw new RangeError(`No FX rate on file for ${value.currency}`);
  }
  // Scale in the source currency, then re-denominate exactly via the decimal string.
  const scaled = multiply(value, rate.inrPerUnit);
  return money(toDecimalString(scaled), "INR");
}

/** The rate actually used, so a cell can footnote itself. */
export function rateFor(currency: Currency, rates: FxRates): FxRate | null {
  return currency === "INR" ? null : (rates[currency] ?? null);
}

export function describeRates(rates: FxRates): string {
  return (["USD", "AED"] as const)
    .map((c) => rates[c])
    .filter(Boolean)
    .map((r) => `${r.currency} ₹${r.inrPerUnit.toFixed(2)}`)
    .join(" · ");
}
