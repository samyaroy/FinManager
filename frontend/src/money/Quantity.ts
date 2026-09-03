/**
 * Instrument quantities at 8 decimal places.
 *
 * Crypto needs all eight; US brokers issue fractional shares at six; Indian
 * equities are whole numbers. One type covers all three so a table column
 * doesn't have to know which market it's rendering.
 */

declare const QuantityBrand: unique symbol;

const SCALE_FACTOR = 100_000_000n; // 1e8
export const QUANTITY_DP = 8;

export type Quantity = {
  readonly units: bigint;
  readonly [QuantityBrand]: true;
};

function make(units: bigint): Quantity {
  return { units } as Quantity;
}

export function quantity(amount: string | number): Quantity {
  const raw = typeof amount === "number" ? amount.toFixed(QUANTITY_DP) : amount.trim();
  if (!/^-?\d*(\.\d*)?$/.test(raw) || raw === "" || raw === "-") {
    throw new TypeError(`quantity(): "${raw}" is not a decimal number`);
  }
  const negative = raw.startsWith("-");
  const [whole, fraction = ""] = raw.replace("-", "").split(".");
  const padded = (fraction + "00000000").slice(0, QUANTITY_DP);
  const units = BigInt(whole || "0") * SCALE_FACTOR + BigInt(padded || "0");
  return make(negative ? -units : units);
}

export const ZERO_QUANTITY = make(0n);

export function addQuantity(a: Quantity, b: Quantity): Quantity {
  return make(a.units + b.units);
}

export function subtractQuantity(a: Quantity, b: Quantity): Quantity {
  return make(a.units - b.units);
}

export function isZeroQuantity(a: Quantity): boolean {
  return a.units === 0n;
}

export function compareQuantity(a: Quantity, b: Quantity): number {
  return a.units < b.units ? -1 : a.units > b.units ? 1 : 0;
}

export function quantityToNumber(a: Quantity): number {
  return Number(a.units) / Number(SCALE_FACTOR);
}

/**
 * Trailing zeros are noise in a table: 12 shares should read "12", not
 * "12.00000000", while 0.00412 BTC keeps every digit that matters.
 */
export function formatQuantity(a: Quantity, maxDp: number = QUANTITY_DP): string {
  const negative = a.units < 0n;
  const n = negative ? -a.units : a.units;
  const whole = n / SCALE_FACTOR;
  const fraction = (n % SCALE_FACTOR).toString().padStart(QUANTITY_DP, "0").slice(0, maxDp);
  const trimmed = fraction.replace(/0+$/, "");
  const grouped = new Intl.NumberFormat("en-IN").format(whole);
  return `${negative ? "−" : ""}${grouped}${trimmed ? `.${trimmed}` : ""}`;
}
