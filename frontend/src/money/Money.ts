/**
 * A branded decimal money value.
 *
 * The whole point of the brand is that `number` is *unassignable* to `Money`,
 * so float arithmetic cannot reach the screen (DESIGN.md §6). Amounts are held
 * as a `bigint` count of 1/10_000ths of a major unit — four decimal places, two
 * more than any currency we display, so repeated addition of converted values
 * doesn't drift before the final rounding to paise.
 */

declare const MoneyBrand: unique symbol;

export type Currency = "INR" | "USD" | "AED";

export const CURRENCY_SYMBOL: Record<Currency, string> = {
  INR: "₹",
  USD: "$",
  AED: "dh",
};

/** Internal scale: 4 decimal places. */
export const MONEY_SCALE = 4n;
const SCALE_FACTOR = 10_000n;

export type Money = {
  readonly minor: bigint;
  readonly currency: Currency;
  readonly [MoneyBrand]: true;
};

function make(minor: bigint, currency: Currency): Money {
  return { minor, currency } as Money;
}

/** Construct from a decimal string, an integer, or a float. Strings are exact. */
export function money(amount: string | number, currency: Currency = "INR"): Money {
  return make(toMinor(amount), currency);
}

/** Zero in a given currency. Distinct from "no value recorded" — see DESIGN.md §8.7. */
export function zero(currency: Currency = "INR"): Money {
  return make(0n, currency);
}

function toMinor(amount: string | number): bigint {
  const raw = typeof amount === "number" ? numberToDecimalString(amount) : amount.trim();
  if (!/^-?\d*(\.\d*)?$/.test(raw) || raw === "" || raw === "-") {
    throw new TypeError(`money(): "${raw}" is not a decimal number`);
  }
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = raw.replace("-", "").split(".");
  const padded = (fraction + "0000").slice(0, 4);
  // Round half-up on the digit past our scale rather than truncating.
  const roundUp = fraction.length > 4 && Number(fraction[4]) >= 5;
  let minor = BigInt(whole || "0") * SCALE_FACTOR + BigInt(padded || "0");
  if (roundUp) minor += 1n;
  return negative ? -minor : minor;
}

function numberToDecimalString(n: number): string {
  if (!Number.isFinite(n)) throw new TypeError(`money(): ${n} is not finite`);
  // toFixed(4) matches our scale and avoids exponential notation for small values.
  return n.toFixed(4);
}

// ---------------------------------------------------------------- arithmetic

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new TypeError(
      `Cannot combine ${a.currency} with ${b.currency}. Convert through fx.ts first.`,
    );
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return make(a.minor + b.minor, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return make(a.minor - b.minor, a.currency);
}

export function negate(a: Money): Money {
  return make(-a.minor, a.currency);
}

export function abs(a: Money): Money {
  return make(a.minor < 0n ? -a.minor : a.minor, a.currency);
}

/** Multiply by a plain scalar (a rate, a count, a percentage as a fraction). */
export function multiply(a: Money, factor: number | string): Money {
  const f = toMinor(factor);
  // (minor/S) * (f/S) * S  =  minor * f / S
  return make(divRound(a.minor * f, SCALE_FACTOR), a.currency);
}

export function divide(a: Money, divisor: number | string): Money {
  const d = toMinor(divisor);
  if (d === 0n) throw new RangeError("divide(): division by zero");
  return make(divRound(a.minor * SCALE_FACTOR, d), a.currency);
}

/** Banker-free half-away-from-zero rounding on a bigint quotient. */
function divRound(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const q = n / d;
  const remainder = n % d;
  const rounded = remainder * 2n >= d ? q + 1n : q;
  return negative ? -rounded : rounded;
}

export function sum(values: readonly Money[], currency: Currency = "INR"): Money {
  if (values.length === 0) return zero(currency);
  return values.reduce(add);
}

// ---------------------------------------------------------------- predicates

export function isNegative(a: Money): boolean {
  return a.minor < 0n;
}

export function isZero(a: Money): boolean {
  return a.minor === 0n;
}

export function isPositive(a: Money): boolean {
  return a.minor > 0n;
}

/** -1 | 0 | 1 — for sorting tables on a money column. */
export function compare(a: Money, b: Money): number {
  assertSameCurrency(a, b);
  return a.minor < b.minor ? -1 : a.minor > b.minor ? 1 : 0;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.minor === b.minor;
}

/** The larger of the two, by value. */
export function max(a: Money, b: Money): Money {
  return compare(a, b) >= 0 ? a : b;
}

// ---------------------------------------------------------------- conversion

/**
 * Escape hatch to a float. Only for chart geometry and ratios — never for
 * arithmetic that ends up displayed, and never for a value re-entering `money()`.
 */
export function toNumber(a: Money): number {
  return Number(a.minor) / Number(SCALE_FACTOR);
}

/** Exact decimal string, four places, no grouping. The wire format. */
export function toDecimalString(a: Money): string {
  const negative = a.minor < 0n;
  const n = negative ? -a.minor : a.minor;
  const whole = n / SCALE_FACTOR;
  const fraction = (n % SCALE_FACTOR).toString().padStart(4, "0");
  return `${negative ? "-" : ""}${whole}.${fraction}`;
}

/** a / b as a plain ratio. Returns 0 when b is zero rather than Infinity. */
export function ratio(a: Money, b: Money): number {
  if (b.minor === 0n) return 0;
  return Number(a.minor) / Number(b.minor);
}

/** a as a percentage of b, 0 when b is zero. */
export function percentOf(a: Money, b: Money): number {
  return ratio(a, b) * 100;
}
