# FinManager — project instructions

Personal net worth and income tracker for a portfolio spread across Indian
banks, brokers, government schemes, US and Dubai equities, and crypto. It
replaces a Google Sheets workbook whose summary page disagreed with its own
detail pages.

**React 18 · TypeScript · Vite · Tailwind v4 · FastAPI (not started) · PostgreSQL 16**

## State

| Layer | Where | State |
|---|---|---|
| Frontend | `frontend/` | Complete against `src/api/fixtures/`. 92 tests, builds clean. Runs with no backend. |
| Database | `backend/db/`, `backend/migrations/` | 12 migrations, 42 tables, 125 CHECK constraints, 88/88 constraint tests (`900` + `910`). |
| Backend | `backend/` | FastAPI under `/v1`, price providers, ledger/valuation/analytics services, and the daily price-history jobs. 103 pytest tests; the DB ones need `TEST_DATABASE_ADMIN_URL`. |

Daily price history (`docs/DAILY_PRICE_HISTORY.md`) is built: one EOD close per
trading day in `price_daily`, catch-up after downtime, a complete daily
`networth_snapshots` series, and the §4.8 analytics endpoints.
`docs/PRICE_HISTORY_NOTES.md` records the decisions and what is still open.

## Reference documents

These are deliberately **not** `@`-imported — together they are far too large
for every session's context. Read the relevant one when you touch that area:

| Doc | Read it when |
|---|---|
| `docs/PRODUCT.md` | Changing a screen, its contents, or its empty/loading/error states |
| `docs/DESIGN.md` | Touching tokens, components, charts, or anything visual |
| `docs/FRONTEND_STRUCTURE.md` | Adding files to `frontend/`, or unsure where something belongs |
| `docs/DATABASE.md` | Any schema change. Explains *why* each constraint exists |
| `docs/ERD.md` | Orienting in the schema — diagrams generated from `pg_catalog` |
| `docs/SPEC.md` | Data model, price providers, income schedules, tax rules, build order |
| `docs/DAILY_PRICE_HISTORY.md` | The brief for daily closes, catch-up, snapshots and analytics |
| `docs/PRICE_HISTORY_NOTES.md` | Decisions taken on that brief, deviations, open items |

## Non-negotiables

These caused real bugs or protect real risk. Do not relax them without saying so.

- **Money is never a JS `number`.** `frontend/src/money/Money.ts` is a branded
  type; `NUMERIC` arrives from Postgres as a string. Parse at the API boundary,
  format at the render edge, stay `Money` in between. A float cost basis is
  wrong in a way nobody notices until a tax filing.
- **Never store a CVV.** Not encrypted, not hashed, not at all. `accounts` has
  no such column and a table comment says why. Cards keep `number_last4` only.
- **Nothing stores a computed portfolio value.** Positions derive from
  `transactions` → `tax_lots`. If you are adding a `current_value` column, the
  spreadsheet habit has crept back in.
- **`transactions` is append-only.** `DELETE` raises; `UPDATE` raises on any
  financial field. Corrections post a `REVERSAL`.
- **Income never enters a price-provider call signature.** Every other number
  gets sent outward to look something up; income has nothing to look up. Keep
  that structural so it cannot leak when someone adds a source later.
- **Gain/loss is never encoded by colour alone.** Always a sign and an arrow too.
- **Every market price renders with its freshness mark.** A bare figure implies
  live. `Priced<T>` carries `source` and `asOf` so this is enforced by the type.
- **`price_daily` holds stored closes only.** No forward-fill, no weekend rows,
  no fetch date used as a trade date. A holding with no price is flagged
  (`missing_price`), never valued at 0; the snapshot values it at cost and warns.
- **Vehicles, jewellery and insurance stay out of the allocation targets.**
  `physical_assets.is_investable` is `CHECK (is_investable = false)`.

## Gotchas already paid for

Do not rediscover these.

- A Postgres function named `dec` **does not parse** — `DEC` is the SQL keyword
  for `DECIMAL`. The encryption helpers are `sm_encrypt` / `sm_decrypt`.
- plpgsql surfaces `restrict_violation` as **23001** (not `2F004`) and
  `no_data_found` as **P0002** (not `02000`). Write error handling against those.
- Testing a `DEFERRABLE INITIALLY DEFERRED` constraint requires
  `SET CONSTRAINTS ALL IMMEDIATE` inside the exception block — deferred triggers
  otherwise fire at COMMIT, outside the handler's scope.
- Alembic revisions must import SQL loaders from `migrations/sql.py`, **not**
  from `migrations/env.py`. `env.py` runs the migrations at import time, so
  importing from it re-enters the runner and hangs.
- Mermaid clips every label if you override `fontFamily` with a webfont — it
  lays out before the font loads. Leave its default face alone.
- `price_snapshots` partitions are cut on **UTC** month boundaries. In an IST
  session `date_trunc('month', now())` is 5½ hours early; compare in UTC.
- In one SQL statement, a subquery does not see what a volatile function
  called in the same statement changed (it reads the statement's snapshot).
  Check a function's effects in a separate statement.
- The amendment guards compare with the database's real `CURRENT_DATE`. A test
  that simulates `now` must keep any *amendment* within the real last week.
- Pydantic's `to_camel` makes `volatility_30d` into `volatility30D`; give such
  fields an explicit alias.
- The ISIN validator is case-insensitive by design; the column CHECK uses
  `isin_is_canonical()`, which also requires uppercase. Without that,
  `INE018A01030` and `ine018a01030` both store and defeat the unique index.

## Conventions

- **Adding an asset category** is config, not a page: one file in
  `frontend/src/domain/categories/` plus one line in `registry.ts`. No new
  route, no new component — `CategoryPage` renders all of them.
- **Adding a migration** means a new `.sql` pair (`backend/db/schema/` and
  `backend/db/schema/down/`) plus a revision that runs them.
  `alembic revision --autogenerate` is **not** used: the schema relies on
  domains, enums, plpgsql, partitioning, `EXCLUDE` and RLS, none of which
  autogenerate can express. Every migration must survive
  upgrade → downgrade to base → upgrade; CI checks it.
- **A component moves from `features/` up to `ui/` only when a second feature
  imports it.** If its props mention a domain concept (`holding`, `policy`,
  `fy`), it belongs to a feature.
- No barrel files, no `utils.ts`, named exports only, `@/` alias to `src/`.
- Colour comes from tokens, never a hex literal in a component — charts included.

## Commands

```bash
make db-up          # Postgres + Redis
make db-migrate     # alembic upgrade head
make db-test        # 88 constraint tests (900 + 910) on a scratch database
make backend-test   # pytest; integration tests need Postgres up
make backfill ARGS="--from 2024-01-01 --dry-run"   # closes, FX, snapshots
make db-reset       # drop, recreate, migrate — destroys local data
make frontend-dev   # Vite on :5173, runs on fixtures
make frontend-test  # vitest
make help           # everything
```

## Known open items

- The frontend reads fixtures, not an API. `src/api/schema.d.ts` is maintained
  by hand in a flattened style that mirrors the Pydantic DTOs; `npm run gen:api`
  emits a different (`paths`/`components`) document, so use it to check the
  hand-written types against the live OpenAPI, not to overwrite them.
- `account_snapshots_guard` returns `NEW` on DELETE, which is NULL, so every
  delete of an account snapshot is silently skipped (0 rows, no error). Fixing
  it changes a shipped trigger: ask first. See `docs/PRICE_HISTORY_NOTES.md` §5.
- Where the app runs (always-on host or a laptop) is undecided; catch-up makes
  either work.
- Three figures in the original workbook disagreed with their own detail pages
  — Indian Stocks by exactly 2×, US Stocks by ~2×, Mutual Funds by ₹2,000.
  Resolve them by hand before importing any real data; `docs/DATABASE.md` §1 has
  the table.
- Tax rates and thresholds live in the `tax_parameters` table, never in code.
  They change with every Budget, and historic years must keep computing with
  the rules that applied then.
