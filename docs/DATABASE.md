# Super Money — Database Design

PostgreSQL 16 · 43 tables · 7 views · 122 CHECK constraints · 50/50 constraint tests passing

Every statement in this document was executed against a live PostgreSQL 16.13 instance. The DDL in `schema/` loads clean from an empty database, and `schema/900_tests.sql` proves each business rule by attempting to violate it.

---

## 1. The governing idea

**Make invalid states unrepresentable, not merely discouraged.**

The workbook this replaces had three categories where the summary page disagreed with its own detail page — Indian Stocks by exactly 2×. In a spreadsheet nobody can tell which side is right, because both numbers are independently typed. The fix isn't validation on the way in; it's a shape where the contradiction cannot be written down.

Everything below follows from that. Where a rule can live in the schema, it lives in the schema — not in a service layer that a migration script or a hurried importer can bypass.

```
                    ┌──────────────┐
                    │ transactions │  append-only, the only truth
                    └──────┬───────┘
                           │ derived
                 ┌─────────┴──────────┐
                 ▼                    ▼
           ┌──────────┐        ┌──────────────┐
           │ tax_lots │───────▶│ lot_disposals│  realised gains
           └────┬─────┘        └──────────────┘
                │ + latest_prices + fx_rates
                ▼
     ┌────────────────────────┐
     │ v_positions_by_instrument │  blended cost across brokers
     │ v_positions_by_account    │  the same lots, pivoted
     │ v_allocation_drift        │  actual vs effective-dated target
     └────────────────────────┘
```

Nothing stores a current value. If you find yourself adding a `current_value` column, the spreadsheet habit has crept back in.

---

## 2. Numeric types — the decision that cannot be retrofitted

```sql
CREATE DOMAIN money_amt AS NUMERIC(20, 6);   -- 14 integer digits + 6 decimals
CREATE DOMAIN qty       AS NUMERIC(38, 18);  -- 20 integer digits + 18 decimals
```

`qty` is 18 decimals rather than the 8 your DriveWealth positions need, because ERC-20 tokens use 18 and widening a numeric column on a large table later is a rewrite. PostgreSQL's `NUMERIC` is variable-length, so the unused precision costs nothing on disk.

**Never `FLOAT`, anywhere.** You hold `0.0000938` BTC and `1.18918002` NVDA. A float cost basis is wrong in a way nobody notices until a tax filing.

Every money column is paired with a `currency` referencing a `currencies` lookup — not a free-text char(3) — so a typo'd `'IRN'` fails at insert rather than silently creating a fourth currency.

---

## 3. Instrument identity

Every instrument carries exactly one stable `uid`, and three constraints keep it honest:

```sql
CONSTRAINT instruments_uid_shape CHECK (
  uid ~ '^(ISIN:[A-Z]{2}[A-Z0-9]{9}[0-9]|CG:[a-z0-9][a-z0-9-]*|INTERNAL:[A-Z0-9][A-Z0-9._-]*)$'
),
CONSTRAINT instruments_uid_matches_isin CHECK (
  (isin IS NULL     AND uid NOT LIKE 'ISIN:%') OR
  (isin IS NOT NULL AND uid = 'ISIN:' || isin)
),
CONSTRAINT instruments_isin_canonical CHECK (isin IS NULL OR isin_is_canonical(isin))
```

`isin_is_valid()` implements the ISO 6166 check digit in plpgsql. It validated all 17 real ISINs from your sheet and rejected every mutation of them I threw at it — transposed digits, wrong check digit, wrong length.

**One finding worth the trouble.** The validator is deliberately case-insensitive, but the column CHECK uses `isin_is_canonical()`, which additionally requires the stored value to be uppercase. Without that, `INE018A01030` and `ine018a01030` would both validate, both be stored, and defeat the unique index — splitting one position into two.

Two more checks that catch real filing errors:

```sql
-- Spot crypto is outside ISO 6166 by definition
CONSTRAINT instruments_crypto_has_no_isin CHECK (kind <> 'CRYPTO' OR isin IS NULL),

-- INF = MF scheme, INE = company, IN0 = government security
CONSTRAINT instruments_in_prefix_matches_form CHECK (...)
```

The second one is what catches your SBI Nifty Bank ETF being filed as a company share. It carries `INF200KA1580` — legally an MF scheme, even though it trades on the NSE like a stock. `legal_form` and `asset_class` are separate columns for exactly this reason, and the constraint stops them drifting apart.

The `isin` unique index is **partial** (`WHERE isin IS NOT NULL`), so two instruments can never claim one ISIN, while any number legitimately have none.

---

## 4. The ledger is append-only

```sql
CREATE TRIGGER transactions_append_only
  BEFORE UPDATE OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_append_only();
```

`DELETE` raises unconditionally. `UPDATE` raises if any financial field changed; `note` and `settle_date` stay editable. A mistake is corrected by posting a `REVERSAL`, and a constraint trigger verifies the reversal exactly mirrors its target — same account, instrument and currency, negated quantity and cash. A transaction can be reversed at most once (partial unique index on `reverses_id`).

### Sign conventions as a constraint

```sql
CONSTRAINT txn_sign_convention CHECK (
  CASE txn_type
    WHEN 'BUY'      THEN quantity > 0 AND cash_delta < 0
    WHEN 'SELL'     THEN quantity < 0 AND cash_delta > 0
    WHEN 'DIVIDEND' THEN quantity = 0 AND cash_delta > 0
    WHEN 'BONUS'    THEN quantity > 0 AND cash_delta = 0
    ...
  END
)
```

This is the cheapest high-value constraint in the schema. Full double-entry would be more rigorous but makes broker CSV import painful for a single-user tracker; signed quantity plus signed cash with a per-type check catches the error class that actually occurs — a SELL imported with a positive quantity, which silently doubles a position.

`txn_not_future` rejects trades dated ahead of tomorrow. A mistyped year is the most common manual-entry error and the hardest to spot later.

### Idempotent import

```sql
CREATE UNIQUE INDEX transactions_source_ref_unique
  ON transactions (account_id, source_ref) WHERE source_ref IS NOT NULL;
```

Re-importing the same broker file is a no-op rather than a duplicate book. `import_batches` records a SHA-256 of every uploaded file, and a unique index stops the same file being imported twice into the same account at all.

---

## 5. Three temporal patterns, deliberately different

Getting these confused is how time-series data rots. Each has its own shape.

### a. Append-only snapshots — `account_snapshots`, `asset_valuations`, `price_snapshots`

```sql
PRIMARY KEY (account_id, as_of)
```

Your sheet held one balance per account, overwritten on each update, so the history didn't exist. Here an update appends a dated row. A guard trigger refuses to amend a snapshot older than 7 days unless the session explicitly sets `app.allow_backdated_amend` — correcting today's typo is easy, silently rewriting last year is deliberate.

`price_snapshots` is `PARTITION BY RANGE (ts)` monthly, so retention is a `DROP TABLE` on a partition rather than a `DELETE` over millions of rows. A `latest_prices` table is kept in step by an AFTER trigger whose `WHERE lp.ts < EXCLUDED.ts` means a late-arriving stale tick can never overwrite a newer one.

### b. Effective-dated configuration — `target_allocations`, `interest_rates`

```sql
valid daterange NOT NULL,
CONSTRAINT target_no_overlap
  EXCLUDE USING gist (user_id WITH =, category WITH =, valid WITH &&)
```

`btree_gist` lets an EXCLUDE constraint mix equality columns with a range column, which is what makes "two target weights for one category at the same instant" impossible rather than merely unlikely. Same pattern versions interest rates — so a savings-rate change regenerates *future* payments without rewriting posted ones.

A deferred constraint trigger enforces that target weights sum to 100 at every instant they change, so a multi-row rebalance applies in one transaction.

> **This is where testing earned its keep.** My first version of that trigger self-joined `target_allocations` without de-duplicating the boundary dates, and reported your ten targets as summing to 1000%. A `DISTINCT` in a CTE fixed it. A constraint nobody has watched fail is a comment, not a guarantee.

### c. Immutable event log — `transactions`, `income_entries`

Covered above. Never updated in place.

---

## 6. The duplicate-coupon guard

This is the single most important constraint in the income module.

```sql
CREATE UNIQUE INDEX income_entries_one_per_payment
  ON income_entries (schedule_payment_id) WHERE schedule_payment_id IS NOT NULL;

CONSTRAINT income_origin_link CHECK (
  (origin = 'DERIVED' AND schedule_payment_id IS NOT NULL) OR
  (origin = 'MANUAL'  AND schedule_payment_id IS NULL)
)
```

Interest and coupons post themselves from `schedule_payments`; salary and reimbursements you log by hand. Without the unique index, you eventually hand-enter a coupon for a bond that already posted it, and nothing catches the duplicate because **both rows look legitimate on their own**. The index makes a schedule payment postable exactly once, however many times a file is re-imported.

`is_taxable` is a per-entry flag rather than a property of `income_kind`, because the two cases that need it are different in kind: a reimbursement is money received that isn't income, and PPF interest is real income that happens to be exempt. `income_exempt_has_ref` forces an exemption to cite its section, so `10(11)` is recorded rather than remembered.

`schedule_payments.variance` is a generated column (`actual − scheduled`). A generated payment is a prediction; when the bank credits something different the actual wins, and the variance is usually TDS that wasn't modelled.

---

## 7. Constraints that encode domain rules

These are the ones worth reading, because each represents a mistake the schema now prevents.

| Constraint | What it stops |
|---|---|
| `accounts_purpose_thresholds` | Storing a floor *and* a target on one account. Your sheet's "Maintain Balance Level" meant a minimum for Travel and a savings goal for Long-term Savings; with one column, a goal at 79% looked identical to an overdrawn account. |
| `accounts_deposit_terms_complete` | An FD without principal, rate, frequency and maturity — the four fields its income schedule is generated from. Log it once, or don't log it. |
| `accounts_depository_iff_demat` | A demat account with no depository, or a savings account claiming CDSL. |
| `check_bo_id_shape` (trigger) | A CDSL BO ID that isn't 16 digits, or an NSDL ID that isn't `IN` + 14. Runs on plaintext before encryption, because ciphertext can't be pattern-matched. |
| `physical_never_investable` | A car entering the allocation denominator. `is_investable` is `CHECK (is_investable = false)` — the application cannot set it true. |
| `vehicle_rc_term` | An RC validity beyond the 15-year private-vehicle term. |
| `policy_motor_links_asset` | A motor policy floating free of the vehicle it covers — the IDV is both the premium basis and the asset's valuation mark. |
| `policy_valuations_kind_guard` | A term-life policy acquiring a surrender value. Term cover has no value until it pays out; only endowment and ULIP can be valued as assets. |
| `policy_employer_no_premium` | Employer group cover claiming a premium you pay and a deduction you claim. |
| `policy_deduction_matches_kind` | A health policy claiming 80C, or life premiums claiming 80D. |
| `fa_as_of_is_31_dec` | **The calendar-year trap.** Schedule FA reports foreign assets as at 31 December while everything else is Apr–Mar. The CHECK pins the date so the two clocks can't be interchanged. |
| `doc_form67_has_due` | A Form 67 record with no due date — filed a day after the ITR and the foreign tax credit is forfeited outright. |
| `check_lot_not_overdrawn` | Disposals against a lot exceeding what the lot held. |
| `check_goal_weights` | One account allocated over 100% across goals. |

---

## 8. Encryption and what is deliberately absent

```sql
CREATE FUNCTION sm_encrypt(plain text) RETURNS bytea
  AS $$ SELECT pgp_sym_encrypt(plain, current_setting('app.enc_key')); $$;
```

The key lives in the application environment and enters the session as a GUC. It is never stored in the database, so a stolen dump is not a payslip.

Encrypted at the column: full account numbers, IFSC, CIF, folio, BO ID, policy number, engine and chassis numbers, and every income and TDS amount. Stored in the clear: `number_last4` only, because that is all the UI needs.

**There is no `cvv` column and there never will be.** A CVV must not be stored by anyone — not encrypted, not hashed. The absence is documented as a table comment so a future migration doesn't add one back as a convenience.

`audit_log` records *that* a sensitive row changed, by whom, and which column names — never the values. An audit trail that copies the payslip it protects is not an audit trail.

RLS is enabled and **forced** on all 17 user-owned tables from day one. Single-user today, but retrofitting RLS onto a live schema is unpleasant, and a bug in one query should not be able to cross a boundary that may exist later.

*(The `sm_` prefix exists because a function named `dec` fails to parse — `DEC` is the SQL keyword for `DECIMAL`. Found by running it.)*

---

## 9. Proof it works

`db/tests/900_constraints.sql` attempts 50 operations that should be impossible and one happy path; `db/tests/910_price_history.sql` adds 38 checks for §12. `make db-test` runs both. The original run of 900:

```bash
psql -f schema/001_foundations.sql        # … through 007
psql -f schema/900_tests.sql
```

```
 passed | failed | total
--------+--------+-------
     50 |      0 |    50
```

Three of those "failures" on the first run were my *test expectations* being wrong about SQLSTATE codes, not the schema: plpgsql surfaces `restrict_violation` as `23001` (not `2F004`) and `no_data_found` as `P0002` (not `02000`). Worth knowing before you write error handling against them.

One more thing the harness needed: `SET CONSTRAINTS ALL IMMEDIATE` inside the exception block. Deferred constraint triggers fire at COMMIT, which is outside a plpgsql handler's scope — without it, three deferred constraints appeared untested when they were merely untestable.

### The number the spreadsheet could not produce

Seeded with your two real L&T purchases — 3 units at Upstox and 10 at IndMoney:

```
      name       |     isin     | units | cost_basis | blended_avg_cost | broker_count
-----------------+--------------+-------+------------+------------------+--------------
 Larsen & Toubro | INE018A01030 |    13 |   44877.19 |        3452.0915 |            2
```

Four unrelated rows across two BO IDs in the sheet. One position here, grouped by ISIN, with the blended average cost you'd actually use to decide whether to add or trim.

---

## 10. Operational notes

- **Migrations:** Alembic, one revision per file above. Never edit a shipped migration; add a new one.
- **Partitions:** `ensure_price_snapshot_partitions()` (migration 0008) keeps months to two ahead, run on startup and monthly by `maintain-partitions`, which warns if `DEFAULT` still holds rows. Old months go through `drop_old_price_snapshot_partitions()` (0012), see §12.
- **`fx_convert()` raises rather than returning NULL** when no rate exists. A silently NULL conversion propagates into a net worth total as a missing lakh.
- **Backups:** nightly `pg_dump`, encrypted, off-box. The encryption key must be backed up separately — lose it and every encrypted column is unrecoverable. Test a restore before you need one.
- **`tax_parameters` holds every rate and threshold.** Nothing in application code may hardcode a tax number; when a Budget changes one, it changes here and historic years still compute correctly.

---

## 11. What I deliberately did not do

- **Full double-entry bookkeeping.** More rigorous, but it doubles the row count and makes broker CSV import genuinely painful for a single user. The signed-quantity-plus-signed-cash CHECK catches the error class that actually happens.
- **Temporal tables / system versioning.** The audit log plus append-only ledger covers what you'd realistically need to answer. Full bitemporal modelling is a large complexity budget for a personal tracker.
- **TimescaleDB.** Native declarative partitioning is enough at this scale. Revisit if `price_snapshots` passes tens of millions of rows.
- **Storing computed portfolio values.** Every attempt to cache one is a chance for the summary and the detail to disagree again, which is the exact problem this replaces.

---

## 12. Daily price history (migrations 0008–0012)

The brief is `docs/DAILY_PRICE_HISTORY.md`; the decisions are in `docs/PRICE_HISTORY_NOTES.md`.

| Rev | Adds | Why it is shaped this way |
|---|---|---|
| 0008 | `ingest_runs`, `price_snapshot_partitions()`, `ensure_price_snapshot_partitions(from, through)` | A run log that cannot contradict itself: `status` is set iff `finished_at` is, a `FAILED` run carries an `error`, job names are kebab-case. Partition maintenance detaches `DEFAULT`, creates each missing month, moves that month's rows out of `DEFAULT`, and reattaches it, because Postgres refuses to create a partition whose range `DEFAULT` already holds rows for. With no arguments it never reaches past two months ahead: a far-future tick is likelier a unit error than a tick. |
| 0009 | `price_daily (instrument_id, trade_date)` and `guard_price_daily_amendment` | One canonical close per instrument per trading day. CHECKs: close and adj_close positive, never after tomorrow, never `LIVE`, and `source = 'DERIVED'` iff `staleness = 'DERIVED'`, so an estimate cannot pass as a published close. The guard refuses UPDATE or DELETE of a close older than 7 days (23001) unless `app.allow_backdated_amend` is on; inserting an old row is fine, which is what backfill does. It returns `OLD` on DELETE, so an allowed delete really happens. |
| 0010 | `price_source` value `'ECB'` | FX history comes from the ECB series (via Frankfurter), not RBI. `ALTER TYPE … ADD VALUE` runs in an autocommit block. |
| 0011 | `instrument_category()`, `position_qty_at()`, `holding_value_daily(user, from, to)` | Value on any past date from the ledger: quantity (reversals excluded) × the last close on or before the date × that date's FX, with FIFO cost basis at each lot's own rate. A missing price or rate gives NULL and a flag, never 0. SECURITY INVOKER, so RLS applies. Nothing is stored. |
| 0012 | `price_snapshot_retention(keep_days)`, `drop_old_price_snapshot_partitions(keep_days)` | Drops a tick month older than the window only if it has no `MANUAL` price (a hand-typed price exists nowhere else) and every provider tick has a `price_daily` close within a day of its UTC date. Anything else is kept, with the reason, for the monthly job to report. |

`networth_snapshots` is now a complete daily series, materialised for date D from `holding_value_daily` and the latest balances and valuations on or before D. The nightly job and `rebuild_networth_snapshots` share one code path, and a test holds them equal.
