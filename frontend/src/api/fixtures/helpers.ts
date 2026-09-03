/**
 * Fixture helpers.
 *
 * Dates are relative to now so the demo data never goes stale: a deposit that
 * matures "in 34 days" keeps testing the 90-day attention rule next month too.
 */

import type { MoneyDTO, PricedDTO } from "../schema";
import type { SourceKind } from "@/domain/freshness";
import type { Currency } from "@/money/Money";

export function m(amount: number | string, currency: Currency = "INR"): MoneyDTO {
  return { amount: typeof amount === "number" ? amount.toFixed(4) : amount, currency };
}

const DAY = 86_400_000;

export function daysFromNow(days: number): string {
  return new Date(Date.now() + days * DAY).toISOString().slice(0, 10);
}

export function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

export function daysAgo(days: number): string {
  return new Date(Date.now() - days * DAY).toISOString();
}

export function priceOf(
  amount: number,
  source: SourceKind,
  asOf: string,
  provider: string,
  currency: Currency = "INR",
): PricedDTO {
  return { price: m(amount, currency), source, asOf, provider };
}

/** The month key `YYYY-MM`, `back` months before the current one. */
export function monthKey(back: number): string {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

/** A deterministic pseudo-random in [0,1) so the fixtures don't jitter per render. */
export function seeded(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43_758.5453;
  return x - Math.floor(x);
}
