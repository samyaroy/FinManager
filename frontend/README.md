# Super Money — web

The React frontend described in [`DESIGN.md`](../docs/DESIGN.md),
[`PRODUCT.md`](../docs/PRODUCT.md) and the frontend structure brief.

**React 18 · TypeScript · Vite · Tailwind v4 · Radix · TanStack Query · Recharts**

```bash
npm install
npm run dev      # http://localhost:5173
```

## Running without a backend

The API in the wider repo does not exist yet, so `npm run gen:api` has nothing to
introspect. The app therefore ships with a **fixture dataset** that stands in for
it: a realistic Indian household balance sheet across ten investable categories,
two foreign markets, an exchange, physical assets, policies and cards.

`src/api/client.ts` picks the source from one variable:

| `VITE_API_URL` | Behaviour |
|---|---|
| unset (default) | Serves `src/api/fixtures/` with a 220 ms delay, so loading skeletons are exercised rather than skipped |
| set | Real `fetch`, bearer auth, one-shot refresh-and-replay on 401, `ApiError` normalisation |

Nothing above `client.ts` knows which is in play. Switching to a live API is a
one-line env change; deleting the fixtures folder afterwards touches nothing else.

Fixture dates are relative to now (`daysFromNow(34)`), so the demo data never
goes stale — a deposit maturing "in 34 days" still exercises the 90-day attention
rule next month.

## Scripts

```bash
npm run dev        # Vite dev server
npm run build      # tsc --noEmit && vite build
npm run gen:api    # regenerate src/api/schema.d.ts from the running API
npm run check:api  # regenerate and fail on diff — for CI
npm run lint       # oxlint
npm run test       # vitest (83 tests)
```

## How the pieces fit

```
money/     branded decimals        →  number is unassignable to Money
domain/    types + pure functions  →  no React; columns emit data, not JSX
api/       wire types + hooks      →  the only place strings become Money
ui/        design system           →  zero domain knowledge
features/  screens                 →  own their components and local logic
app/       cross-cutting state     →  mode, privacy, theme, financial year
```

Three decisions carry most of the weight.

**Money is a branded bigint.** `money("0.1")` plus `money("0.2")` is exactly
`0.3000`; `number` will not type-check into a `Money` slot, so float arithmetic
cannot reach the screen. Decimal strings become `Money` at exactly one boundary
(`src/api/parse.ts`) and nowhere else.

**Categories are config, not pages.** `src/domain/categories/registry.ts` holds
sixteen entries; `features/categories/CategoryPage.tsx` is the only component
that renders any of them, through one route (`/networth/category/:key`). Adding
a category is a file plus a registry line — no route, no component.

Because `domain/` holds no React, a column returns a `Cell` descriptor rather
than JSX, and `ui/money/CellView.tsx` decides how it looks. The registry stays
testable without a renderer.

**A car cannot get a drift bar.** `AllocationPolicy` is a union: a category is
either `{ targeted: true, targetPct }` or `{ targeted: false, reason }`.
`buildAllocationRows` accepts only the first, so vehicles, jewellery, policies
and cards are excluded from the rebalancing denominator by the type system
rather than by a filter someone has to remember. `registry.test.ts` asserts it,
and asserts the ten remaining targets sum to 100%.

## Additions to the given structure

Three files the brief did not list, each with a reason:

- `api/parse.ts` — the DTO → domain boundary. Keeping it out of `client.ts` (transport) and out of each query module (would be duplicated eleven times) is what makes "strings become `Money` in exactly one place" true.
- `api/queries/instruments.ts` — deposits, bonds, PPF, funds, physical assets and cards. `holdings.ts` covers anything with a market quote; these are valued from their own terms and don't fit `Holding`.
- `domain/categories/cells.ts` — the `Cell` constructors that keep column definitions readable.

`api/schema.d.ts` is hand-authored as a stand-in for the generated file. It is
marked as such at the top and `npm run gen:api` overwrites it wholesale.

`ui/primitives/` is hand-built on Radix rather than pulled with the shadcn CLI,
which needs an interactive prompt. The styling follows the DESIGN.md §5 mapping,
and `components.json` is present so `npx shadcn@latest add <component>` resolves
to the right paths.

The tab strip is styled as shadcn `Tabs` but built from `NavLink`s: a tab here is
a route, not local state, so it must be a real link and derive its active state
from the URL.

## Tests

```
money/__tests__/    33  ₹19,96,075 · ₹19.96L · ₹1.2Cr, float drift, currency mixing
domain/__tests__/   33  ISIN check digits, 31 Mar / 1 Apr, Schedule FA's calendar year, drift
__tests__/          17  the real routes and real fixtures, no mocked hooks
```

The three the wider README singles out as having plausible-looking wrong answers
— rupee formatting, financial-year boundaries, the ISIN check digit — are
covered first and against real ISINs.

## Known gaps

- **No e2e suite.** `test:e2e` is wired for Playwright but no specs are written; the jsdom smoke tests cover the same journeys (mode switch, drill-down, blur toggle) at a lower fidelity.
- **Write paths are optimistic.** `Log income`, `Add transaction` and `Record balances` post, invalidate and toast correctly, but the fixture store is read-only, so the new row does not appear until a real API is behind them.
- **`useLivePrices` is inert against fixtures.** The SSE subscription and its cache-patching logic are written and typed but only run when `VITE_API_URL` is set.
