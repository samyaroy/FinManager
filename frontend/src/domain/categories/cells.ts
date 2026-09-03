/**
 * Cell constructors. Shorthand so a column definition reads as a column and not
 * as a pile of object literals.
 */

import type { Money } from "@/money/Money";
import type { Quantity } from "@/money/Quantity";
import type { SourceKind } from "../freshness";
import type { IsinStatus } from "../instrument";
import type { BadgeTone, Cell } from "./types";

export const text = (value: string, options: { muted?: boolean; strong?: boolean; hint?: string } = {}): Cell =>
  value ? { kind: "text", value, ...options } : { kind: "empty" };

export const cash = (
  value: Money,
  options: { compact?: boolean; blurable?: boolean; dp?: number } = {},
): Cell => ({
  kind: "money",
  value,
  ...options,
});

export const cashNative = (value: Money, native: Money): Cell => ({
  kind: "money-native",
  value,
  native,
});

export const delta = (value: Money, pct?: number): Cell => ({ kind: "delta", value, pct });

export const pct = (value: number, signed = false): Cell => ({ kind: "pct", value, signed });

export const weight = (value: number, showBar = false): Cell => ({ kind: "weight", value, showBar });

export const date = (value: string | null, relative = false): Cell => ({
  kind: "date",
  value,
  relative,
});

export const badge = (label: string, tone: BadgeTone = "outline"): Cell => ({
  kind: "badge",
  label,
  tone,
});

export const isin = (value: string | null, status: IsinStatus): Cell => ({
  kind: "isin",
  value,
  status,
});

export const freshness = (source: SourceKind, asOf: string): Cell => ({
  kind: "freshness",
  source,
  asOf,
});

export const qty = (value: Quantity, dp?: number): Cell => ({ kind: "quantity", value, dp });

export const instrument = (
  name: string,
  options: { ticker?: string; source?: SourceKind; asOf?: string } = {},
): Cell => ({ kind: "instrument", name, ...options });

export const sparkline = (values: number[], accent: string, label: string): Cell => ({
  kind: "sparkline",
  values,
  accent,
  label,
});

export const stack = (primary: Cell, secondary: string): Cell => ({
  kind: "stack",
  primary,
  secondary,
});

export const cells = (...items: Cell[]): Cell => ({ kind: "cells", items });

export const empty: Cell = { kind: "empty" };

/** Money that may not be recorded: null renders `—`, not `₹0`. */
export const cashOrEmpty = (value: Money | null | undefined): Cell =>
  value ? cash(value) : empty;
