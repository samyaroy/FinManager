/**
 * Display formatting. DESIGN.md §8.
 *
 * Rule 1: Indian grouping comes from `Intl.NumberFormat("en-IN")`, never from a
 * hand-rolled regex. Rule 7: `—` means "no value recorded"; `₹0` means the value
 * is genuinely zero. The two are different and the UI must not conflate them.
 */

import {
  CURRENCY_SYMBOL,
  abs,
  isNegative,
  toDecimalString,
  toNumber,
  type Currency,
  type Money,
} from "./Money";

export type { Money, Currency };

const LAKH = 100_000;
const CRORE = 10_000_000;

export type FormatOptions = {
  /** `₹19.96L` / `₹1.2Cr` instead of `₹19,96,075`. */
  compact?: boolean;
  /** Decimal places. Defaults to 0 for INR, 2 for foreign currencies. */
  dp?: number;
  /** Drop the currency symbol — for columns already headed with one. */
  bare?: boolean;
  /** Always show a leading + or −. */
  signed?: boolean;
};

/** The placeholder for "nothing recorded here". Never used for a real zero. */
export const EMPTY_MARK = "—";

export function formatMoney(value: Money, options: FormatOptions = {}): string {
  const { compact = false, bare = false, signed = false } = options;
  const symbol = bare ? "" : CURRENCY_SYMBOL[value.currency];
  const negative = isNegative(value);
  const magnitude = abs(value);

  const body = compact
    ? formatCompactBody(magnitude, value.currency)
    : formatFullBody(magnitude, options.dp ?? defaultDp(value.currency));

  const sign = negative ? "−" : signed ? "+" : "";
  return `${sign}${symbol}${body}`;
}

/** The name the app uses everywhere; handles non-INR values via the Money itself. */
export const formatINR = formatMoney;

function defaultDp(currency: Currency): number {
  return currency === "INR" ? 0 : 2;
}

function formatFullBody(magnitude: Money, dp: number): string {
  const decimal = toDecimalString(magnitude); // exact, 4dp, unsigned
  const [whole, fraction = ""] = decimal.split(".");

  let wholePart = BigInt(whole);
  let fractionPart = fraction.slice(0, dp);

  if (dp === 0) {
    // Round the whole rupee rather than truncating it.
    if (Number(fraction[0] ?? "0") >= 5) wholePart += 1n;
  } else if (fraction.length > dp && Number(fraction[dp]) >= 5) {
    const bumped = (BigInt(fractionPart || "0") + 1n).toString().padStart(dp, "0");
    if (bumped.length > dp) {
      wholePart += 1n;
      fractionPart = "".padStart(dp, "0");
    } else {
      fractionPart = bumped;
    }
  }

  const grouped = new Intl.NumberFormat("en-IN").format(wholePart);
  return dp > 0 ? `${grouped}.${fractionPart.padEnd(dp, "0")}` : grouped;
}

function formatCompactBody(magnitude: Money, currency: Currency): string {
  const n = toNumber(magnitude);

  // Lakh and crore are Indian conventions; foreign currencies get K/M.
  if (currency === "INR") {
    if (n >= CRORE) return `${trim(n / CRORE)}Cr`;
    if (n >= LAKH) return `${trim(n / LAKH)}L`;
  } else {
    if (n >= 1_000_000) return `${trim(n / 1_000_000)}M`;
    if (n >= 1_000) return `${trim(n / 1_000)}K`;
  }
  return formatFullBody(magnitude, defaultDp(currency));
}

/** Two decimals, trailing zeros removed: 1.20 → "1.2", 19.96075 → "19.96". */
function trim(n: number): string {
  return n.toFixed(2).replace(/\.?0+$/, "");
}

// ------------------------------------------------------------------ percents

export function formatPercent(value: number, dp = 1): string {
  if (!Number.isFinite(value)) return EMPTY_MARK;
  return `${value.toFixed(dp)}%`;
}

export function formatSignedPercent(value: number, dp = 1): string {
  if (!Number.isFinite(value)) return EMPTY_MARK;
  const sign = value < 0 ? "−" : "+";
  return `${sign}${Math.abs(value).toFixed(dp)}%`;
}

/** Percentage *points* — the unit allocation drift is measured in. */
export function formatPP(value: number, dp = 1): string {
  if (!Number.isFinite(value)) return EMPTY_MARK;
  const sign = value < 0 ? "−" : "+";
  return `${sign}${Math.abs(value).toFixed(dp)}pp`;
}

// --------------------------------------------------------------------- dates

const DATE_FORMAT = new Intl.DateTimeFormat("en-IN", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return EMPTY_MARK;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return EMPTY_MARK;
  return DATE_FORMAT.format(d);
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return EMPTY_MARK;
  return `${DATE_FORMAT.format(d)}, ${d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })} IST`;
}
