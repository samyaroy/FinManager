/**
 * Freshness is part of the data, not metadata about it. DESIGN.md §1.
 *
 * A price without a source and an age is a lie by omission: it *looks* live.
 * `Priced<T>` makes that structural — you cannot hold a market value in this app
 * without also holding where it came from and when.
 */

export type SourceKind = "LIVE" | "DELAYED" | "EOD" | "DERIVED" | "MANUAL";

export const SOURCE_LABEL: Record<SourceKind, string> = {
  LIVE: "Live",
  DELAYED: "15-min delayed",
  EOD: "End of day",
  DERIVED: "Derived from the ledger",
  MANUAL: "Hand-entered",
};

/** The one-line explanation shown in tooltips and the freshness bar. */
export const SOURCE_NOTE: Record<SourceKind, string> = {
  LIVE: "Polled continuously; this is the current market price.",
  DELAYED: "Free exchange feeds run roughly fifteen minutes behind.",
  EOD: "NAVs publish once a day after the market closes.",
  DERIVED: "Computed from recorded transactions, not fetched.",
  MANUAL: "Typed in by hand. It is as current as the day you last updated it.",
};

/** A value that carries its provenance. */
export type Priced<T> = {
  readonly value: T;
  readonly source: SourceKind;
  /** ISO timestamp of the quote, not of the fetch. */
  readonly asOf: string;
  /** The provider that produced it, for the error banner: "NSE", "AMFI", "CoinGecko". */
  readonly provider?: string;
};

export function priced<T>(
  value: T,
  source: SourceKind,
  asOf: string,
  provider?: string,
): Priced<T> {
  return { value, source, asOf, provider };
}

/** Age in milliseconds. Negative ages (clock skew) clamp to zero. */
export function ageOf(asOf: string, now: Date = new Date()): number {
  const then = new Date(asOf).getTime();
  if (Number.isNaN(then)) return Number.POSITIVE_INFINITY;
  return Math.max(0, now.getTime() - then);
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "14s ago", "6 days ago" — the phrasing used in the freshness bar. */
export function relativeTime(asOf: string, now: Date = new Date()): string {
  const age = ageOf(asOf, now);
  if (!Number.isFinite(age)) return "never";
  if (age < MINUTE) return `${Math.max(1, Math.round(age / 1000))}s ago`;
  if (age < HOUR) return `${Math.round(age / MINUTE)} min ago`;
  if (age < DAY) {
    const hours = Math.round(age / HOUR);
    return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  }
  const days = Math.round(age / DAY);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}

/**
 * Whether a value is old enough that the UI should say so loudly rather than
 * just marking it. Thresholds differ by source: a manual balance six days old is
 * ordinary, a live crypto price six minutes old is not.
 */
const STALE_AFTER: Record<SourceKind, number> = {
  LIVE: 5 * MINUTE,
  DELAYED: 2 * HOUR,
  EOD: 3 * DAY,
  DERIVED: Number.POSITIVE_INFINITY,
  MANUAL: 30 * DAY,
};

export function isStale(p: Pick<Priced<unknown>, "source" | "asOf">, now = new Date()): boolean {
  return ageOf(p.asOf, now) > STALE_AFTER[p.source];
}

/** One source's health, for the freshness bar and the provider-down banner. */
export type SourceStatus = {
  readonly provider: string;
  readonly label: string;
  readonly source: SourceKind;
  readonly asOf: string;
  /** Set when the last fetch failed; the UI names the source and its last success. */
  readonly failedSince?: string | null;
};

export function describeStatus(status: SourceStatus, now = new Date()): string {
  return `${status.label} · ${SOURCE_LABEL[status.source].toLowerCase()}, ${relativeTime(
    status.asOf,
    now,
  )}`;
}
