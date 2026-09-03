-- =====================================================================
-- Super Money — 004 · Prices, FX, and every time series
--
-- Three temporal patterns live here and they are deliberately different:
--   1. Append-only snapshots   (prices, balances, valuations)
--   2. Effective-dated config  (targets, rates)  — no overlaps allowed
--   3. Immutable event log     (transactions, in 003)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. price_snapshots — partitioned by month. Keep fine granularity for a
-- week, daily closes forever; the partition boundary is where retention
-- is applied by dropping a partition rather than deleting rows.
-- ---------------------------------------------------------------------

CREATE TABLE price_snapshots (
  instrument_id uuid NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  ts            timestamptz NOT NULL,
  price         money_amt NOT NULL CHECK (price >= 0),
  currency      ccy NOT NULL REFERENCES currencies(code),
  source        price_source NOT NULL,
  staleness     freshness NOT NULL,
  PRIMARY KEY (instrument_id, ts, source)
) PARTITION BY RANGE (ts);

CREATE TABLE price_snapshots_2026_09 PARTITION OF price_snapshots
  FOR VALUES FROM ('2026-09-01') TO ('2026-10-01');
CREATE TABLE price_snapshots_2026_10 PARTITION OF price_snapshots
  FOR VALUES FROM ('2026-10-01') TO ('2026-11-01');
CREATE TABLE price_snapshots_default PARTITION OF price_snapshots DEFAULT;

CREATE INDEX price_snapshots_latest_idx
  ON price_snapshots (instrument_id, ts DESC);

COMMENT ON COLUMN price_snapshots.staleness IS
  'Recorded at fetch time, not inferred at read time. An AMFI NAV is EOD '
  'the moment it is written; a manual DFM price is MANUAL forever. The UI '
  'must never have to guess how live a number is.';

-- Latest price per instrument. A narrow table beats a MAX() over a large
-- partitioned set on every dashboard load.
CREATE TABLE latest_prices (
  instrument_id uuid PRIMARY KEY REFERENCES instruments(id) ON DELETE CASCADE,
  ts            timestamptz NOT NULL,
  price         money_amt NOT NULL CHECK (price >= 0),
  currency      ccy NOT NULL REFERENCES currencies(code),
  source        price_source NOT NULL,
  staleness     freshness NOT NULL
);

-- Kept in step by the writer, and only ever moves forward in time.
CREATE OR REPLACE FUNCTION upsert_latest_price()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO latest_prices AS lp (instrument_id, ts, price, currency, source, staleness)
  VALUES (NEW.instrument_id, NEW.ts, NEW.price, NEW.currency, NEW.source, NEW.staleness)
  ON CONFLICT (instrument_id) DO UPDATE
    SET ts = EXCLUDED.ts, price = EXCLUDED.price, currency = EXCLUDED.currency,
        source = EXCLUDED.source, staleness = EXCLUDED.staleness
    WHERE lp.ts < EXCLUDED.ts;   -- a late-arriving old tick never wins
  RETURN NULL;
END; $$;

CREATE TRIGGER price_snapshots_latest
  AFTER INSERT ON price_snapshots
  FOR EACH ROW EXECUTE FUNCTION upsert_latest_price();

-- ---------------------------------------------------------------------
-- FX. Every INR conversion in the app resolves through this table — never
-- a constant, and never an implicit "today's rate" that changes an old
-- report the next time it is opened.
-- ---------------------------------------------------------------------

CREATE TABLE fx_rates (
  base    ccy NOT NULL REFERENCES currencies(code),
  quote   ccy NOT NULL REFERENCES currencies(code),
  as_of   date NOT NULL,
  rate    NUMERIC(20,10) NOT NULL CHECK (rate > 0),
  source  text NOT NULL,
  PRIMARY KEY (base, quote, as_of),
  CONSTRAINT fx_not_self CHECK (base <> quote)
);

CREATE INDEX fx_rates_lookup_idx ON fx_rates (base, quote, as_of DESC);

-- Rate as at a date, falling back to the most recent prior rate — markets
-- close, weekends exist, and a valuation must not fail on a Sunday.
CREATE OR REPLACE FUNCTION fx_rate_at(p_base ccy, p_quote ccy, p_on date)
RETURNS NUMERIC LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p_base = p_quote THEN 1::numeric ELSE (
    SELECT rate FROM fx_rates
     WHERE base = p_base AND quote = p_quote AND as_of <= p_on
     ORDER BY as_of DESC LIMIT 1
  ) END;
$$;

CREATE OR REPLACE FUNCTION fx_convert(
  p_amount money_amt, p_from ccy, p_to ccy, p_on date
) RETURNS money_amt LANGUAGE plpgsql STABLE AS $$
DECLARE r NUMERIC;
BEGIN
  r := fx_rate_at(p_from, p_to, p_on);
  IF r IS NULL THEN
    RAISE EXCEPTION 'no FX rate for %→% on or before %', p_from, p_to, p_on
      USING ERRCODE = 'no_data_found';
  END IF;
  RETURN round(p_amount * r, 6);
END; $$;

COMMENT ON FUNCTION fx_convert IS
  'Raises rather than returning NULL when no rate exists. A silently NULL '
  'conversion propagates into a net worth total as a missing lakh.';

-- ---------------------------------------------------------------------
-- 2. account_snapshots — balances as an append-only series.
--
-- The sheet held one balance per account, overwritten on each update, so
-- the history did not exist. One row per account per observation date.
-- ---------------------------------------------------------------------

CREATE TABLE account_snapshots (
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  as_of       date NOT NULL,
  balance     money_amt NOT NULL,
  currency    ccy NOT NULL REFERENCES currencies(code),
  source      freshness NOT NULL DEFAULT 'MANUAL',
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, as_of),
  CONSTRAINT snapshot_not_future CHECK (as_of <= CURRENT_DATE)
);

CREATE INDEX account_snapshots_series_idx
  ON account_snapshots (account_id, as_of DESC);

-- Correcting a typo is fine; silently rewriting last year's balance is
-- not. Amending a snapshot older than 7 days requires an explicit
-- session flag, so it is a deliberate act rather than an accident.
CREATE OR REPLACE FUNCTION guard_snapshot_amendment()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.as_of < CURRENT_DATE - 7
     AND COALESCE(current_setting('app.allow_backdated_amend', true), 'off') <> 'on' THEN
    RAISE EXCEPTION
      'refusing to amend the % snapshot for account % — set app.allow_backdated_amend to proceed',
      OLD.as_of, OLD.account_id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER account_snapshots_guard
  BEFORE UPDATE OR DELETE ON account_snapshots
  FOR EACH ROW EXECUTE FUNCTION guard_snapshot_amendment();

-- ---------------------------------------------------------------------
-- networth_snapshots — nightly materialisation. Recomputing a year of
-- history from the ledger on every dashboard load would be slow and
-- pointless; this is the table the trend chart reads.
-- ---------------------------------------------------------------------

CREATE TABLE networth_snapshots (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  as_of          date NOT NULL,
  investable     money_amt NOT NULL,
  physical       money_amt NOT NULL DEFAULT 0,
  protection     money_amt NOT NULL DEFAULT 0,
  liabilities    money_amt NOT NULL DEFAULT 0,
  total          money_amt GENERATED ALWAYS AS
                   (investable + physical + protection - liabilities) STORED,
  currency       ccy NOT NULL REFERENCES currencies(code),
  computed_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, as_of),
  CONSTRAINT networth_liabilities_nonneg CHECK (liabilities >= 0)
);

-- Per-category values behind each snapshot, so the trend can be split.
CREATE TABLE networth_snapshot_lines (
  user_id     uuid NOT NULL,
  as_of       date NOT NULL,
  category    asset_class NOT NULL,
  value       money_amt NOT NULL,
  cost_basis  money_amt NOT NULL,
  PRIMARY KEY (user_id, as_of, category),
  FOREIGN KEY (user_id, as_of)
    REFERENCES networth_snapshots(user_id, as_of) ON DELETE CASCADE
);

-- ---------------------------------------------------------------------
-- 3. Effective-dated configuration — no overlapping periods, ever.
--
-- btree_gist lets an EXCLUDE constraint mix an equality column with a
-- range column, which is what makes "two target weights for the same
-- category at the same time" impossible rather than merely unlikely.
-- ---------------------------------------------------------------------

CREATE TABLE target_allocations (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  category   asset_class NOT NULL,
  target_pct pct NOT NULL CHECK (target_pct >= 0 AND target_pct <= 100),
  valid      daterange NOT NULL,

  CONSTRAINT target_valid_nonempty CHECK (NOT isempty(valid)),
  CONSTRAINT target_no_overlap
    EXCLUDE USING gist (user_id WITH =, category WITH =, valid WITH &&)
);

-- Target weights must sum to 100 at every instant they are all defined.
-- DEFERRED so a multi-row rebalance can be applied in one transaction.
CREATE OR REPLACE FUNCTION check_targets_sum_100()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bad record;
BEGIN
  -- Check the sum at every instant the set of targets changes. The
  -- boundaries CTE is not optional: joining the table to itself without
  -- de-duplicating the boundary dates multiplies the sum by the row count.
  FOR bad IN
    WITH boundaries AS (
      SELECT DISTINCT user_id, lower(valid) AS d
      FROM target_allocations
      WHERE lower(valid) IS NOT NULL
    )
    SELECT b.user_id, b.d, SUM(t.target_pct) AS s
      FROM boundaries b
      JOIN target_allocations t
        ON t.user_id = b.user_id AND t.valid @> b.d
     GROUP BY b.user_id, b.d
    HAVING SUM(t.target_pct) <> 100
  LOOP
    RAISE EXCEPTION
      'target allocations for user % sum to % percent on %, not 100',
      bad.user_id, bad.s, bad.d
      USING ERRCODE = 'check_violation';
  END LOOP;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER target_allocations_sum_100
  AFTER INSERT OR UPDATE OR DELETE ON target_allocations
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_targets_sum_100();

-- Interest rates change (savings, PPF). Versioning them means a change
-- regenerates FUTURE payments without rewriting the ones already posted.
CREATE TABLE interest_rates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id  uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  rate        rate_pct NOT NULL,
  valid       daterange NOT NULL,
  note        text,
  CONSTRAINT rate_valid_nonempty CHECK (NOT isempty(valid)),
  CONSTRAINT rate_no_overlap
    EXCLUDE USING gist (account_id WITH =, valid WITH &&)
);

-- ---------------------------------------------------------------------
-- provider_health — so the UI can say "NSE prices last updated 40 min
-- ago" instead of quietly showing a stale number as current.
-- ---------------------------------------------------------------------

CREATE TABLE provider_health (
  provider        price_source PRIMARY KEY,
  last_success_at timestamptz,
  last_failure_at timestamptz,
  consecutive_failures int NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  last_error      text
);
