# Daily price history: implementation brief

**Audience:** an implementing agent working in `samyaroy/FinManager`. Read all of this before you write any code.
**Put this file at:** `docs/DAILY_PRICE_HISTORY.md`.

---

## 0. Goal

The aim is that, once an instrument is bought, its value is tracked automatically every day without anyone typing a price. Concretely:

1. Every held instrument gets **one canonical end-of-day (EOD) price per trading day**. Prices are fetched by scheduled jobs, **backfilled** from the first purchase date, and **caught up** automatically after the machine has been off.
2. Using the ledger, the value of any holding and of the whole net worth can be computed **for any past date**.
3. `networth_snapshots` becomes a complete, correct daily series. Charts and analytics (returns, drawdown, volatility, allocation over time) then have data to work with.

Do these in this priority order:

1. Indian equities and ETFs (NSE/BSE)
2. US equities
3. Sovereign Gold Bonds (SGBs)
4. Mutual funds
5. Crypto
6. FX, which is required by step 2 anyway

Out of scope:
- Intraday history.
- Real-time streaming, which already exists.
- Dubai prices, which stay manual.
- Accrual-valued instruments (FDs, PPF, RBI floating-rate bonds, T-bills). See §4.4 for how they enter net worth.

---

## 1. Read these first, in this order

1. `CLAUDE.md` lists the invariants and the known gotchas.
2. `docs/DATABASE.md` explains why each constraint exists. Two principles from it matter most here:
   - "Nothing stores a current value."
   - The three temporal patterns.
3. `docs/BACKEND.md` sets out the API contract, how money is serialised, the RLS trap and the "Do not" list. All of those apply here too.
4. `backend/db/schema/004_prices_series.sql`. It contains:
   - `price_snapshots`, `latest_prices`, `fx_rates`
   - `fx_rate_at` and `fx_convert`
   - `networth_snapshots` and `networth_snapshot_lines`
   - `provider_health`
5. `backend/app/workers/scheduler.py` and `jobs.py`.
6. `backend/app/providers/*`: the base protocol, yfinance, amfi, coingecko, fx, `market_hours.py`, and the registry if there is one.
7. `backend/app/services/snapshots.py`, `valuation.py` and `analytics.py`.

`BACKEND.md` refers to `api/`, but the code lives in `backend/`. **The code layout wins.**

Before you change anything, write `docs/PRICE_HISTORY_NOTES.md` with three sections: what exists, what is missing, and what you plan to change. If anything below contradicts what you find in the code, the code and schema are the truth. Note the contradiction there and ask.

---

## 2. What already exists (verified 2 Dec 2026). Extend it; do not rebuild it.

| Piece | State |
|---|---|
| `price_snapshots` | Tick table. `PRIMARY KEY (instrument_id, ts, source)`, `PARTITION BY RANGE (ts)` monthly. Partitions exist only for **2026-09, 2026-10 and DEFAULT**. |
| `latest_prices` | Kept up to date by an AFTER INSERT trigger on `price_snapshots`. It only moves forward in time. |
| `fx_rates` | `(base, quote, as_of)` PK. `fx_rate_at()` falls back to the most recent earlier rate; `fx_convert()` raises if there is no rate at all. |
| `networth_snapshots` and `networth_snapshot_lines` | Nightly materialisation, with per-category lines. This is the **only** stored computed value, and it is allowed. |
| `provider_health` | One row per `price_source`. |
| `instrument_identifiers` | Maps `(provider, external_id)` to an instrument. This is where Yahoo symbols, AMFI scheme codes and CoinGecko ids live. |
| Enums | `price_source` = YFINANCE, AMFI, COINGECKO, RBI, **IBJA**, BROKER, MANUAL, DERIVED. `freshness` = LIVE, DELAYED, **EOD**, **DERIVED**, MANUAL. `instrument_kind` includes **SGB** and BOND. |
| Jobs | `fetch-prices` runs every minute (YFINANCE/AMFI/COINGECKO ticks into `price_snapshots`). `fetch-fx` runs Mon–Fri at 18:00. `generate-payments` runs at 00:10. `snapshot-networth` runs at 23:55. |

---

## 3. Phase 0: fix these defects before building anything

1. **Partitions have run out.** Ticks for November and December 2026 are landing in `price_snapshots_default`. `DATABASE.md` says that partition must stay empty.
   - You **cannot** `CREATE TABLE … PARTITION OF` for a month while the DEFAULT partition holds rows for that month. Postgres rejects it.
   - The migration must, in one transaction, for each missing month:
     1. detach the default partition;
     2. create the monthly partition;
     3. move that month's rows into it;
     4. reattach the default partition.
   - Add a `maintain-partitions` job (on the 1st of each month, and on startup) that keeps the next **two** months created.
   - If the default partition is ever non-empty, log a warning in `ingest_runs` (see §4.7).
2. **No daily close exists.** The schema comment says "keep fine granularity for a week, daily closes forever", but nothing produces daily closes. Sections 4.1 and 4.5 fix that.
3. **The FX job runs too early.** ECB reference rates publish at about 16:00 CET, which is about 20:30 IST in winter and 19:30 IST in summer. A run at 18:00 IST always fetches the previous day's rate.
   - Move the job to 21:30 IST and add catch-up.
   - `provider_health` records this provider as `'RBI'`, but the source is Frankfurter/ECB. Add a `price_source` value such as `'ECB'`. `ALTER TYPE … ADD VALUE` must go in its own migration. Ask the human first (§6).
4. **The net worth snapshot uses mid-session US prices.** The US market is open from about 20:00 to 02:30 IST, so a snapshot at 23:55 IST values US stocks mid-session. Section 4.5 moves the snapshot so that date D is computed after every market has closed for D.
5. **Missing data is lost silently.**
   - If the machine is off, those days are missing forever.
   - In `fetch_prices`, a symbol that returns no quote is skipped with `continue` and nothing is recorded. Record every miss.

Phase 0 is done when:
- `price_snapshots_default` is empty;
- partitions exist through next month + 1;
- a test proves rows for a month held in DEFAULT move cleanly into their new partition.

---

## 4. Design

### 4.1 Daily closes: a new `price_daily` table

Use a separate table instead of overloading `price_snapshots`:
- tick partitions can then be dropped for retention, while daily closes are kept forever;
- analytics queries stay simple;
- it is small: a few hundred instruments × about 250 trading days a year.

```sql
CREATE TABLE price_daily (
  instrument_id uuid        NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  trade_date    date        NOT NULL,          -- the MARKET's date, never the fetch date
  close         money_amt   NOT NULL CHECK (close > 0),   -- unadjusted, as traded
  adj_close     money_amt   CHECK (adj_close > 0),        -- split/bonus adjusted, nullable
  currency      ccy         NOT NULL REFERENCES currencies(code),
  source        price_source NOT NULL,
  staleness     freshness   NOT NULL,          -- EOD for exchange closes, DERIVED for computed marks
  fetched_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (instrument_id, trade_date),
  CONSTRAINT price_daily_not_future CHECK (trade_date <= CURRENT_DATE + 1)
);
CREATE INDEX price_daily_series_idx ON price_daily (instrument_id, trade_date DESC);
```

Rules:
- **The trading date is the market's local date.**
  - NSE/BSE: the IST date.
  - NYSE/NASDAQ: the `America/New_York` date.
  - Crypto: the UTC date, using the 00:00 UTC close.
  - Mutual funds: the date printed on the NAV.
- **Write a row only for days the market traded.** Never forward-fill into the table. Carrying a price forward over weekends and holidays happens at read time (§4.3).
- **Upserts are idempotent.** Re-running a job for the same date changes nothing unless the provider's value changed.
- Add a **guard trigger** like `guard_snapshot_amendment`: updating a row older than 7 days needs `app.allow_backdated_amend = on`. Inserting a new old row is fine, because backfill does that.
- **The latest-price bridge.** After upserting a close, also insert it into `price_snapshots` with `ts` = that market's closing time and `staleness = 'EOD'`. That lets `latest_prices` move forward on days when no live ticks arrived because the machine was off. The existing trigger ignores it if a newer tick is already there.
- No RLS on this table. It holds public market data, like the other price tables.
- Add the constraint tests to `backend/db/tests` in the existing style.

### 4.2 Quantity held on a date

Positions on date D come from the **ledger**, not from `tax_lots`, because lots describe only the current state.

- Quantity at D = the sum of the signed `quantity` of all non-reversed transactions with trade date ≤ D.
- Use a SQL function such as `position_qty_at(user_id, instrument_id, on_date)`, or a set-returning version over a date range. Respect RLS: run it inside `session_scope`.
- Corporate actions (BONUS and any split types the ledger already has) are ledger rows, so quantity history already includes them.
- **Never multiply `adj_close` by ledger quantity.** Value is unadjusted `close` × ledger quantity. `adj_close` is only for return series.

### 4.3 Value on a date: derived, never stored per holding

```
value_inr(D) = qty_at(D)
             × close on the latest trade_date ≤ D            (carry forward; flag if older than 5 days)
             × fx_rate_at(currency, 'INR', D)
```

- Provide this as a SQL function or view, for example `v_holding_value_daily(from, to)` built with `generate_series` over dates. It is computed when requested.
- **Do not create a per-holding daily value table.** `DATABASE.md` forbids stored computed values. `networth_snapshots` is the single exception, and it can be rebuilt from scratch.
- If there is no close at all on or before D, return the row with a `missing_price` flag. Never return 0, which would silently drop a holding from the total.

### 4.4 Source and timing for each asset class

| Asset class | Kind | Source (existing provider) | Identifier | Close final at | History for backfill |
|---|---|---|---|---|---|
| Indian equities and ETFs | EQUITY, ETF, REIT | Yahoo (`yfinance_provider`) | `SYMBOL.NS` (BSE `.BO` as fallback) | about 16:00 IST. The NSE close is a VWAP of the last 30 minutes, published after 15:30. | Yahoo history (daily, `auto_adjust=False`, so you get both close and adj close) |
| US equities | EQUITY, ETF | Yahoo | ticker | 16:00 ET (01:30/02:30 IST) | Yahoo history |
| Mutual funds | MUTUAL_FUND | AMFI (`amfi_provider`) | scheme code | NAV published by about 23:00 IST | `https://api.mfapi.in/mf/{scheme_code}` returns full history with `dd-mm-yyyy` dates |
| Crypto | CRYPTO | CoinGecko | coin id | 00:00 UTC | `/coins/{id}/market_chart/range`. **Check the demo-key limit on how far back it goes** (it may be 365 days) and handle it. |
| SGB | SGB | **Human decision needed (§6).** | ISIN, NSE symbol | — | — |
| FX | — | Frankfurter/ECB (`fx_provider`) | USD, AED → INR | about 16:00 CET | the Frankfurter time-series endpoint. Check the base URL the existing provider uses. |

**SGB valuation options.** Present these to the human; don't pick one yourself:
- **A. IBJA 999 gold rate × units** (1 unit = 1 g). `price_source = 'IBJA'`, `staleness = 'EOD'`. This is the economically correct mark, because RBI redeems SGBs at the average of IBJA's 999 closing price over the 3 previous business days. IBJA publishes about twice a business day, but has no official API. Scraping `ibjarates.com` needs its terms checked first.
- **B. NSE last trade** of the specific series, via Yahoo if the symbol exists. Many series are thinly traded or missing. Use it only if a trade happened within the last 5 sessions.
- **C. International-derived estimate:** `GC=F` (USD per troy ounce) × USDINR ÷ 31.1035. Store as `DERIVED`. This leaves out Indian import duty and premium, so it reads several percent **low**. Use it only as a labelled fallback.

The 2.5% SGB interest already flows through schedules and income. Never add accrued interest into the SGB price.

**Accrual-valued holdings** (FDs, RDs, PPF, RBI floating-rate bonds, T-bills) have no market price:
- If `valuation.py` can already value them as of a date, the net worth rebuild (§4.6) uses that.
- If it can't, include principal and posted interest, mark the line `DERIVED`, and list the gap in `PRICE_HISTORY_NOTES.md`.
- Don't invent a pricing model.

### 4.5 Jobs (APScheduler, `timezone="Asia/Kolkata"`, every job idempotent)

| id | Schedule (IST) | Does |
|---|---|---|
| `eod-in` | Mon–Fri 18:30 | Upsert today's NSE/BSE closes |
| `eod-us` | Tue–Sat 07:30 | Upsert the **previous US session's** closes, dated by the New York date. Safe across DST: the 2026 US changes were 8 Mar and 1 Nov. |
| `eod-mf` | Daily 23:30, plus 08:15 as a retry | Upsert NAVs, dated by the NAV date |
| `eod-crypto` | Daily 05:45 (00:15 UTC) | Upsert the 00:00 UTC close for the UTC date just ended |
| `eod-sgb` | Mon–Fri 17:45, if option A is chosen | Upsert the gold mark |
| `fx-daily` | Daily 21:30 | Upsert the ECB reference rate. Replaces the 18:00 job. |
| `snapshot-networth` | Daily 08:30 | Upsert `networth_snapshots` for **yesterday**, when every market has closed. The live dashboard figure still comes from `latest_prices`. Replaces the 23:55 job. |
| `maintain-partitions` | 1st of month 00:30, plus startup | §3.1 |
| `catch-up` | On startup, plus every 6 h | For every job above, find the dates missing since its last successful run (`ingest_runs`), then backfill and re-snapshot them. |

Leave `fetch-prices` (the per-minute ticks) as it is for live quotes.

**Catch-up is the most important job.** The app runs through `docker compose` on a personal machine, which is often off. Without catch-up, every closed lid is a permanent hole in the charts.

### 4.6 Backfill

There are three entry points, all using the same code:
1. **Startup or periodic catch-up** (above).
2. **A new holding.** When a transaction creates the first position in an instrument, queue a backfill starting 5 days before its first trade date.
3. **CLI:** `python -m app.scripts.backfill --from 2020-01-01 [--to …] [--instrument UID] [--dry-run] [--allow-amend]`

Requirements:
- Batch symbols. Never send one request per holding where the provider supports batching. Rate-limit:
  - Yahoo: batched downloads with a sleep between them.
  - CoinGecko demo: stay under its per-minute cap.
  - mfapi: about 1 request per second.
- Make it resumable, with per-instrument progress, and idempotent, by upserting on the primary key.
- After prices are backfilled, run `rebuild_networth_snapshots(user_id, from, to)`. It recomputes every date from the earliest transaction to yesterday, using §4.2 and §4.3. Its output must equal the nightly path for the same date; make that a test.
- Only `--allow-amend` sets `app.allow_backdated_amend` for the session.

### 4.7 Run log and data quality

Add a new table `ingest_runs`:
- `id`, `job`, `started_at`, `finished_at`
- `status`: OK, PARTIAL or FAILED
- `target_dates daterange`
- `rows_upserted`
- `symbols_missing text[]`
- `warnings text[]`
- `error`

It has no RLS, because it holds market data. Keep `provider_health` up to date as it is now, and record each failure with the correct provider.

Checks to run before an upsert. A check that trips writes a **warning**; it doesn't block the row:
- The close moved by more than 20% from the previous close (more than 40% for crypto). If Yahoo `actions` shows a split or bonus that day, the warning reads "possible split/bonus: record the corporate action in the ledger". **Never auto-post a ledger row.**
- The last close is older than 5 trading days, so the price is stale.
- The DEFAULT partition is not empty (§3.1).

### 4.8 API for charts and analytics

Follow `BACKEND.md`: money as decimal strings, camelCase field names, errors mapped the existing way.

| Method | Path | Returns |
|---|---|---|
| GET | `/v1/instruments/{uid}/prices?from&to` | `[{date, close, adjClose, currency, source, staleness}]` |
| GET | `/v1/holdings/{uid}/value?from&to` | `[{date, quantity, close, fxRate, valueInr, costBasisInr, missingPrice}]` |
| GET | `/v1/networth/trend?from&to&split=category` | The existing endpoint, now backed by a complete series. `split` reads `networth_snapshot_lines`. |
| GET | `/v1/analytics/series?from&to&scope=total\|category\|instrument` | Daily returns, TWRR, max drawdown, rolling 30d/90d volatility. **Extend `analytics.py`; don't duplicate it.** |
| GET | `/v1/ingest/runs?limit` | The run log, for a freshness or health view |

New endpoints add to the contract. Add their DTOs to `frontend/src/api/schema.d.ts`, plus fixtures, in the same change, and say so in the PR description. Don't change any **existing** DTO.

---

## 5. Build order and definition of done

Do not start a phase until the previous phase's check passes.

| # | Scope | Done when |
|---|---|---|
| 0 | Partitions, partition job, missing-symbol logging | The DEFAULT partition is empty. Partitions exist through month +2. The test that moves rows out of DEFAULT passes. |
| 1 | `price_daily` with its migration, guard and tests; `ingest_runs`; the `eod-in` job; backfill CLI; catch-up | Every NSE holding has a daily close from its first trade date to the last session. Running the job twice inserts nothing. A simulated 5-day outage is filled exactly, with no rows for weekends or holidays. |
| 2 | FX time-series backfill and job fix; the `eod-us` job | US rows carry New York dates, including across both DST switch dates. `fx_rate_at` resolves for every date from the first USD transaction. |
| 3 | SGB marks, after the human's decision | Each SGB has a daily mark with the right `source` and `staleness`. |
| 4 | `eod-mf` and `eod-crypto` | Correct NAV dates. Crypto dated by UTC date. The CoinGecko history limit is handled and documented. |
| 5 | Snapshot moved to 08:30 for D−1; `rebuild_networth_snapshots` | A rebuild over the full history equals the nightly path for any sampled date. The L&T reference case from `BACKEND.md` §7 still blends to 13 units at ₹3,452.0915. |
| 6 | Endpoints in §4.8 and the analytics extensions | `npm run gen:api` plus fixtures, with no unexpected diff. TWRR and drawdown match a hand-checked spreadsheet series to 4 decimal places. |
| 7 | Tick retention: drop `price_snapshots` partitions older than 60 days, but only once `price_daily` covers that month | A test proves the drop is refused if a covered month has gaps. |

Every phase ends with: all tests passing **without network access**, and the migrations passing upgrade → downgrade to base → upgrade.

---

## 6. Stop and ask the human before doing any of these

1. Which **SGB mark** to use: A, B or C (§4.4). If A, whether scraping IBJA is acceptable.
2. Adding `'ECB'` (or `'FRANKFURTER'`) to `price_source`.
3. The **backfill start**: each instrument's first trade date (default) or a fixed date.
4. Whether the app should also run on an always-on host. That doesn't change the design, because catch-up is required either way. It only decides whether the schedule times matter in practice.
5. Any change that would touch an existing DTO, constraint or shipped migration.

---

## 7. Do not

- Do not store per-holding daily values or add a `current_value` column. Derive them. `networth_snapshots` is the only materialisation.
- Do not write rows for non-trading days, and do not forward-fill inside the table.
- Do not use the fetch date as the trade date.
- Do not multiply `adj_close` by ledger quantity.
- Do not use `float()` on a price, quantity or amount. Use Decimal only, serialised with `format(d, "f")`.
- Do not let any test hit the network. Use recorded fixtures for Yahoo, mfapi, AMFI, CoinGecko, Frankfurter and IBJA.
- Do not put real holdings, account numbers or personal data in fixtures or seeds. **The repo is public.** Use synthetic data only.
- Do not commit API keys. Use `.env` and `.env.example`.
- Do not weaken a constraint, edit a shipped migration, or run `alembic revision --autogenerate`.
- Do not auto-post corporate actions into the ledger. Warn instead.

## 8. Tests that must exist

- **Providers:** history parsing for each provider from recorded fixtures, including empty responses, holidays and partial batches.
- **Idempotency:** running each job twice gives identical rows.
- **Catch-up:** the last run was N days ago, so exactly the missing trading dates get filled.
- **US dates:** a 07:30 IST Tuesday run writes Monday's date, on both sides of 8 Mar 2026 and 1 Nov 2026.
- **Valuation:** `value_inr(D)` matches a hand computation on seed data, including a weekend (carry-forward) and a missing price (flag, never 0).
- **Net worth:** the rebuild equals the nightly path.
- **Constraints:** the new tables' CHECKs and the guard trigger, written in the `backend/db/tests` style.
- **Partitions:** moving rows out of DEFAULT, and the drop being refused for a month `price_daily` doesn't fully cover.
