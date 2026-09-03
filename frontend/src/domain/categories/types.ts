/**
 * The category configuration contract.
 *
 * Sixteen rail entries, one `CategoryPage` component. A category is a data
 * object — columns, stat tiles, spreads, observations and an allocation policy —
 * not a page. Adding one is a file plus a registry line (README, "Add an asset
 * category"); it is never a new route.
 *
 * `domain/` holds types and pure functions and no React, so a column does not
 * return JSX. It returns a `Cell` — a description of what to show — and
 * `CategoryTable` decides how to draw it. That keeps the registry testable
 * without a renderer and stops presentation logic leaking into the config.
 */

import type { Money } from "@/money/Money";
import type { Quantity } from "@/money/Quantity";
import type { SourceKind } from "../freshness";
import type { IsinStatus } from "../instrument";
import type { AllocationPolicy } from "../allocation";

/** Rail grouping. Mirrors the four headings in PRODUCT.md §3. */
export type RailGroup = "investable" | "physical" | "protection" | "liability";

export const RAIL_GROUP_LABEL: Record<RailGroup, string> = {
  investable: "Categories",
  physical: "Physical assets",
  protection: "Protection",
  liability: "Liabilities",
};

export type BadgeTone = "outline" | "secondary" | "accent" | "brass" | "gain" | "loss";

/** What a table cell shows. Rendered by `CategoryTable`, described here. */
export type Cell =
  | { kind: "text"; value: string; muted?: boolean; strong?: boolean; hint?: string }
  | { kind: "money"; value: Money; compact?: boolean; blurable?: boolean; dp?: number }
  /** INR is the primary figure; the native amount sits muted beside it (DESIGN.md §8.3). */
  | { kind: "money-native"; value: Money; native: Money }
  | { kind: "delta"; value: Money; pct?: number }
  | { kind: "pct"; value: number; signed?: boolean }
  | { kind: "weight"; value: number; showBar?: boolean }
  | { kind: "date"; value: string | null; relative?: boolean }
  | { kind: "badge"; label: string; tone?: BadgeTone }
  /** Unresolved renders as a `resolve` button, never a blank cell (PRODUCT.md §8). */
  | { kind: "isin"; value: string | null; status: IsinStatus }
  | { kind: "freshness"; source: SourceKind; asOf: string }
  | { kind: "quantity"; value: Quantity; dp?: number }
  | { kind: "sparkline"; values: number[]; accent: string; label: string }
  /** Ticker, name and the freshness mark as one cell. */
  | { kind: "instrument"; name: string; ticker?: string; source?: SourceKind; asOf?: string }
  | { kind: "empty" }
  | { kind: "stack"; primary: Cell; secondary: string }
  | { kind: "cells"; items: Cell[] };

/** What a category's `useData` hook hands back. Mirrors React Query's shape. */
export type CategoryQuery<R> = {
  readonly data: R[] | undefined;
  readonly isLoading: boolean;
  readonly error: unknown;
};

export type CategoryRowBase = { readonly id: string };

export type ColumnDef<R> = {
  readonly key: string;
  readonly header: string;
  /** Numbers right-align; labels left-align. */
  readonly align?: "left" | "right";
  readonly cell: (row: R) => Cell;
  /**
   * Present on any column that should be sortable. Tables sort on any numeric
   * column (PRODUCT.md §9), and this is what makes one numeric.
   */
  readonly sortValue?: (row: R) => number | string;
  /** Hidden on narrow viewports, for columns that are detail rather than substance. */
  readonly secondary?: boolean;
};

export type StatDef<R> = {
  readonly label: string;
  readonly value: (rows: readonly R[]) => Cell;
  readonly sub?: (rows: readonly R[]) => string;
};

/**
 * A spread chart: group the rows, sum a weight per group, then draw the same
 * bars the allocation chart uses minus the target tick (DESIGN.md §9).
 */
export type SpreadDef<R> = {
  readonly title: string;
  readonly subtitle?: string;
  readonly groupBy: (row: R) => string;
  readonly weightOf: (row: R) => Money;
};

/** One derived finding. Computed from the rows, never written by hand. */
export type Observation = {
  readonly badge: string;
  readonly headline: string;
  readonly detail: string;
  readonly tone?: "neutral" | "attention";
};

export type ObservationDef<R> = (rows: readonly R[]) => Observation | null;

/** What an empty category says instead of showing a blank table. */
export type EmptyState = {
  readonly headline: string;
  readonly detail: string;
  readonly actionLabel?: string;
};

export type NotePanel = {
  readonly title: string;
  readonly notes: readonly { heading: string; body: string }[];
};

export type CategoryView<R extends CategoryRowBase> = {
  readonly key: string;
  readonly title: string;
  readonly subtitle: string;
  readonly group: RailGroup;
  /** A `--cat-*` token name. Never a hex literal (DESIGN.md §11). */
  readonly accent: string;
  readonly useData: () => CategoryQuery<R>;
  /** The row's contribution to the category total and to spread weights. */
  readonly valueOf: (row: R) => Money;
  /** Cost basis, where the category has one — drives the gain chip. */
  readonly investedOf?: (row: R) => Money;
  readonly stats: readonly StatDef<R>[];
  readonly spreads: readonly SpreadDef<R>[];
  readonly columns: readonly ColumnDef<R>[];
  /**
   * Untargeted categories cannot reach the drift maths — the type forbids it,
   * so a car can never get an allocation bar (DESIGN.md §11).
   */
  readonly allocation: AllocationPolicy;
  readonly observations: readonly ObservationDef<R>[];
  readonly empty: EmptyState;
  readonly notes?: NotePanel;
};

/** Preserves each category's row type at the definition site. */
export function defineCategory<R extends CategoryRowBase>(view: CategoryView<R>): CategoryView<R> {
  return view;
}

/**
 * The registry is heterogeneous — sixteen row types under one map — so the
 * stored type erases the row parameter. Each definition site keeps its own types
 * via `defineCategory`; only the registry and `CategoryPage` see this.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCategoryView = CategoryView<any>;
