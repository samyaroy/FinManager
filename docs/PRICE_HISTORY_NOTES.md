# Price history: working notes

Companion to `docs/DAILY_PRICE_HISTORY.md`, written before any code changed
(2 Dec 2026). The brief's rule applies: where the brief and the code disagree,
the code and schema win, and the disagreement is listed here.

---

## 1. What exists (checked against the code)

| Piece | What the code actually does |
|---|---|
| `price_snapshots` | As the brief says. Monthly partitions for 2026-09 and 2026-10, plus `price_snapshots_default`. `PRIMARY KEY (instrument_id, ts, source)`. |
| `latest_prices` | Maintained by `upsert_latest_price()` (AFTER INSERT on `price_snapshots`); the `WHERE lp.ts < EXCLUDED.ts` stops it moving backwards. |
| `fx_rates` | `(base, quote, as_of)` PK. `fx_rate_at` carries back; `fx_convert` raises `P0002`. |
| `networth_snapshots` / `_lines` | Written by `services/snapshots.py::refresh_networth_snapshot`, for `CURRENT_DATE`. It uses **current** `tax_lots` and **live** `latest_prices`, falling back to `cost_per_unit` when there is no price. So it can only produce today, never a past date. |
| `provider_health` | One row per `price_source`. FX writes `'RBI'`. |
| `instrument_identifiers` | `PRIMARY KEY (instrument_id, provider)`, so there is **one** identifier per provider per instrument. |
| Providers | All use raw `httpx`, not the `yfinance` library. Yahoo uses the v7 `quote` endpoint, AMFI `NAVAll.txt`, CoinGecko `simple/price`, FX `api.frankfurter.app/latest?from=INR`. None has a history method. |
| `market_hours.should_fetch` | Accepts a `holidays` set, but no caller passes one. **There is no exchange holiday table.** |
| Jobs | `fetch-prices` every minute, `fetch-fx` Mon–Fri 18:00, `generate-payments` 00:10, `snapshot-networth` 23:55 (all IST). |
| `fetch_prices` | A symbol with no quote is skipped by `continue`; nothing records it. |
| `analytics.py` | `xirr`, `time_weighted_return(period_returns)`, `maximum_drawdown(values)`. No series builder, no flows, no volatility. |
| `valuation.py` | Only `convert()` through `fx_convert`. It cannot value anything as of a date. |
| Ledger | `post_transaction` creates lots for BUY/SIP and consumes them for SELL. `rebuild_lots` treats a transaction and its reversal as cancelled. BONUS, SPLIT and TRANSFER_* rows never touch `tax_lots`. |
| RLS | `transactions` and `tax_lots` are forced-RLS. A `raw_session` (the jobs' default) sees **zero** transactions. |
| Tests | 9 pytest modules, network-free (`httpx.MockTransport`). One integration test reads `TEST_DATABASE_URL`. DB constraint tests live in `backend/db/tests/900_constraints.sql`; CI fails on any `_t` row with `pass = false`. |
| CI | `.github/workflows/database.yml` runs Postgres 16: upgrade → downgrade base (asserts no relation left) → upgrade, then the constraint suite. |

## 2. Contradictions and surprises

1. **`BACKEND.md` says `api/`; the code is in `backend/`.** The code layout wins, as the brief says.
2. **`frontend/src/api/schema.d.ts` is hand-written**, in a flattened style (`export type HoldingDTO = …`). `npm run gen:api` runs `openapi-typescript`, which would replace the whole file with a `paths`/`components` document. So "`gen:api` with no unexpected diff" (phase 6) cannot pass as written for *any* change. New DTOs will be added by hand in the existing style, as §4.8 asks.
3. **ECB publishes no AED rate.** Frankfurter is ECB data, and AED is not one of the ECB reference currencies. The current FX job asks for `USD,AED` and only ever gets USD back. AED holdings resolve through whatever rate was seeded by hand, carried forward indefinitely. AED is pegged to USD at 3.6725, so AED→INR could be derived from USD→INR. **Decision needed.**
4. **One YFINANCE identifier per instrument.** The `.BO` fallback is derived from the `.NS` symbol at fetch time; a second identifier row cannot be stored.
5. **Yahoo history is per symbol.** The v8 `chart` endpoint (no crumb needed) is one symbol per request. "Batched" therefore means groups of symbols requested concurrently, with a sleep between groups. CoinGecko `market_chart/range` and mfapi are per-id too.
6. **No holiday table.** "No rows for non-trading days" is achieved by writing only what the provider returns for a date (Yahoo, mfapi and IBJA omit holidays). Missing-symbol detection uses the *observed* calendar: a date counts as a trading day for a market if any instrument in that market has a close on it.
7. **The live dashboard reads the snapshot.** `read.networth()` takes `investable` from the latest `networth_snapshots` row. Moving the snapshot to 08:30 for D−1 would make the headline yesterday's figure. To keep the brief's "the live dashboard figure still comes from `latest_prices`", the headline must be computed live. That changes `read.networth()`'s internals, not its DTO.
8. **`networth_snapshot_lines` has no freshness column**, so §4.4's "mark the line DERIVED" for accrual holdings has nowhere to go without a schema change. It is not needed: deposits, PPF and savings are `accounts` valued from recorded `account_snapshots` balances, and the as-of-date version uses the latest balance on or before D. This is exactly what the nightly path does today. FDs, PPF, RBI bonds and T-bills are therefore not priced instruments, and no accrual model is invented.
9. **Postgres version.** CI and Docker use 16; this machine has 15.13 (Homebrew) and no Docker. Local verification runs on 15 against a scratch database, and nothing used here differs between 15 and 16.
10. **A strictly applied backfill guard blocks adjusted-close restatements.** Yahoo rewrites every historic `adj_close` after each dividend. Under the brief's guard (no update older than 7 days without `app.allow_backdated_amend`), a re-run backfill must not raise. The upsert therefore skips rows older than 7 days unless amend is on, and records a warning ("N old rows restated by the provider; re-run with `--allow-amend`") instead of failing the batch.
11. **IBJA's site advises valuation users to use its paid API.** There is no robots.txt (404), and the Terms and Disclaimer panels say nothing about automated access. But the home page says: *"Any party using the IBJA Gold Price for valuation and pricing activities … are advised to subscribe IBJA rates only through OFFICIAL IBJA API."* **Decision needed** before any IBJA fetching is built.

## 3. Decisions taken by the human

- **SGB mark: option A, IBJA Gold 999.** `close` is the PM rate ÷ 10 (IBJA quotes per 10 g; 1 SGB unit = 1 g), with `source = IBJA` and `staleness = EOD`. If only the AM rate has been published, store AM ÷ 10 as `DELAYED` and replace it with PM on a later run. Write no row on IBJA holidays.
  - Read the "Daily Opening and Closing Market Rate" PDF (about 30 days). Fetch at most one page and one PDF per run.
  - Dates older than the PDF covers: `GC=F × USDINR ÷ 31.1035`, `source = DERIVED`, `staleness = DERIVED`, with a warning that these marks read low.
- **IBJA access (item 2.11): build the reader.** The home-page notice is advice, not a prohibition. Use is personal and non-commercial, at most one page and one PDF a day.
- **FX label: add `'ECB'`** to `price_source` in its own migration, and repoint the FX `provider_health` row from `'RBI'`.
- **AED: derive from the USD peg.** AED→INR = USD→INR ÷ 3.6725 on every date a USD rate exists. The peg lives in config (`AED_USD_PEG`), not in code.
- **Backfill start: each instrument's first trade date − 5 days.** The CLI's `--from` overrides it for one run.
- **Always-on host (brief §6.4)** is not decided. It doesn't change the design, because catch-up is required either way.
- **`split=category`** would change the response shape of the existing `/v1/networth/trend`. Instead, the category split is served by a new endpoint, `/v1/networth/trend/categories`, so no existing DTO changes.

## 4. Plan

Phases follow the brief's §5; each ends with pytest (network-free), the
constraint suite, and upgrade → downgrade base → upgrade.

**Migrations** (new files only; no shipped migration is edited):

| Rev | Contents |
|---|---|
| 0008 | `ingest_runs`; `ensure_price_snapshot_partitions(from, through)` (detach DEFAULT → create month → move that month's rows → reattach, per missing month, in the caller's transaction); `price_snapshots_default_count()`. Then calls it for every month held in DEFAULT through current month + 2. The downgrade drops the functions and table and **keeps** the monthly partitions, since dropping them would lose ticks; 004's downgrade drops them with the parent. |
| 0009 | `price_daily`, its index, and the guard trigger on UPDATE/DELETE older than 7 days. |
| 0010 | `ALTER TYPE price_source ADD VALUE 'ECB'` in an `autocommit_block`; repoint the FX `provider_health` row. *Only if approved.* |
| 0011 | `position_qty_at(user, instrument, on)` (ledger-based, reversals excluded) and `holding_value_daily(from, to)` (carry-forward close, `fx_rate_at`, `missing_price` and `stale_price` flags, never 0). Both are SECURITY INVOKER, so RLS applies. |

**Code:**

- `providers/history.py`:
  - a `DailyBar` dataclass and a `HistoryProvider` protocol, separate from `PriceProvider`, which stays untouched;
  - Yahoo v8 chart, with `.NS`→`.BO` fallback and bars dated in the exchange's timezone;
  - mfapi;
  - CoinGecko `market_chart/range`, with the 365-day demo limit clamped and warned about;
  - the Frankfurter time series;
  - IBJA (home page + PDF via `pypdf`);
  - GC=F derivation.
  
  Income has no path into any of them.
- `services/price_history.py`: upsert with the latest-price bridge (newest close per instrument only, so backfill never fills DEFAULT); data-quality checks; per-market catch-up (each instrument's needed range minus what is held, interior gaps included); `ingest_runs` logging.
- `services/snapshots.py`: one as-of-date materialiser, `snapshot_networth_for(user, D)`, used by both the nightly job and `rebuild_networth_snapshots(user, from, to)`.
- `workers/`: `eod-in`, `eod-us`, `eod-mf`, `eod-crypto`, `eod-sgb`, `fx-daily`, `snapshot-networth` (08:30, D−1), `maintain-partitions`, and `catch-up` (startup + 6 h); `fetch_prices` records misses.
- `app/scripts/backfill.py`: the CLI as specified.
- `api/v1/history.py`: the §4.8 endpoints. `/v1/networth/trend` gains optional `from`/`to` only; its DTO is unchanged.
- Frontend: new DTOs in `schema.d.ts` and fixtures for the new endpoints.
- Tests: providers (recorded or synthetic fixtures; nothing copyrighted is committed), idempotency, catch-up, US DST dates, valuation by hand, rebuild == nightly, constraints, and partitions.

## 5. As built, and what is still open

All eight phases (0–7) are on `feat/daily-price-history`. Each commit was checked from a clean `git archive` of that commit.

### Where the build differs from the plan in §4

- **Providers sit beside their live counterparts** (`yfinance_provider.py`, `amfi_provider.py`, `coingecko_provider.py`, `fx_provider.py`, plus a new `ibja_provider.py`), not in one `providers/history.py`. `PriceProvider` is unchanged, and income still has no path into any provider.
- **Migration 0012 (tick retention) was added for phase 7.** The rule for "covered": a partition is dropped only if it has no `MANUAL` price, and only if every provider tick has a `price_daily` close for its instrument within a day of the tick's UTC date. Partitions that hold hand-typed prices are therefore kept indefinitely, by design.
- **The dashboard is computed live** (`live_totals`/`live_lines`). The snapshot now describes a completed day, and today is not one.
- **A DELAYED row counts as a hole.** Otherwise IBJA's AM-only mark would never be replaced by the PM rate, because the next run would start the day after it. Re-asking costs nothing: IBJA serves one PDF whatever window is requested.
- **A dry run writes nothing at all:** no run log, no provider health, no snapshots.
- **Analytics** (`/v1/analytics/series`):
  - Daily return r = (V − outflow) / (V_prev + inflow) − 1. Purchases count from the start of the day; sales and paid-out dividends count at its end.
  - Drawdown is taken on the growth index, not the value.
  - Volatility is annualised with √365, since the series has a point every calendar day.
  - A date with no price has no return, and the next valued date spans it.
  - The `total` scope means **priced holdings**. Balances are left out because their deposits and withdrawals are not recorded as flows. Hand-priced instruments are left out, with a warning.

### Found on the way, not fixed (needs a decision)

- **`account_snapshots_guard` silently cancels deletes.** `guard_snapshot_amendment()` (migration 004) is a BEFORE UPDATE OR DELETE trigger that returns `NEW`, which is NULL on DELETE. So every delete of an account snapshot, recent or allowed, is skipped with "0 rows" and no error; checked on a scratch database. The fix is `RETURN COALESCE(NEW, OLD)` in a new migration. It changes a shipped trigger, so it waits for approval. `price_daily`'s own guard returns `OLD` and is tested for this (910 #215).
- **`ingest_runs` is not per user.** Its warnings name instrument UIDs across all users, and `/v1/ingest/runs` returns them to any signed-in user. That is harmless while there is one user; it needs a role check, or per-user filtering, before there are two.

### Still open

- **Always-on host (brief §6.4).** Catch-up makes a laptop workable, but closes for days the machine was off are fetched late, and CoinGecko's free tier only reaches back 365 days.
- **`npm run gen:api`** still can't serve as the "no unexpected diff" check (§2 item 2). The new DTOs were added by hand; compare them with `/openapi.json` when the frontend switches to the API.
- **Fixtures and seeds with real-looking data.** `db/tests/900_constraints.sql` and DATABASE.md §9 predate this work and describe real purchases. Everything added on this branch is synthetic.
