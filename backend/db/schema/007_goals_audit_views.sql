-- =====================================================================
-- Super Money — 007 · Goals, audit, row-level security, read views
-- =====================================================================

CREATE TABLE goals (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          text NOT NULL,
  target_amount money_amt NOT NULL CHECK (target_amount > 0),
  target_date   date,
  currency      ccy NOT NULL REFERENCES currencies(code),
  is_achieved   boolean NOT NULL DEFAULT false,
  achieved_on   date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT goal_achieved_pair CHECK (is_achieved = (achieved_on IS NOT NULL)),
  CONSTRAINT goal_unique_name UNIQUE (user_id, name)
);

-- A goal is funded by accounts and holdings. Weight lets one account
-- serve two goals without double-counting the balance.
CREATE TABLE goal_links (
  goal_id    uuid NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
  account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
  instrument_id uuid REFERENCES instruments(id) ON DELETE CASCADE,
  weight     pct NOT NULL DEFAULT 100 CHECK (weight > 0 AND weight <= 100),
  CONSTRAINT goal_link_single_target CHECK (
    (account_id IS NOT NULL)::int + (instrument_id IS NOT NULL)::int = 1
  )
);

CREATE UNIQUE INDEX goal_links_account_unique
  ON goal_links (goal_id, account_id) WHERE account_id IS NOT NULL;
CREATE UNIQUE INDEX goal_links_instrument_unique
  ON goal_links (goal_id, instrument_id) WHERE instrument_id IS NOT NULL;

-- An account's total allocation across goals cannot exceed 100%.
CREATE OR REPLACE FUNCTION check_goal_weights()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total pct;
BEGIN
  IF NEW.account_id IS NOT NULL THEN
    SELECT SUM(weight) INTO total FROM goal_links WHERE account_id = NEW.account_id;
    IF total > 100 THEN
      RAISE EXCEPTION 'account % is allocated %%% across goals, over 100%%',
        NEW.account_id, total USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NULL;
END; $$;

CREATE CONSTRAINT TRIGGER goal_links_weight_cap
  AFTER INSERT OR UPDATE ON goal_links
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_goal_weights();

-- ---------------------------------------------------------------------
-- import_batches — every CSV or CAS upload is a batch, so a bad import
-- can be identified and reversed as a unit.
-- ---------------------------------------------------------------------

CREATE TABLE import_batches (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id   uuid REFERENCES accounts(id) ON DELETE SET NULL,
  mapper       text NOT NULL,
  file_name    text NOT NULL,
  file_sha256  char(64) NOT NULL,
  rows_seen    int NOT NULL DEFAULT 0,
  rows_written int NOT NULL DEFAULT 0,
  rows_skipped int NOT NULL DEFAULT 0,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  error        text,
  CONSTRAINT import_sha_shape CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT import_counts_sane CHECK (rows_written + rows_skipped <= rows_seen)
);

-- The same file cannot be imported twice into the same account.
CREATE UNIQUE INDEX import_batches_file_unique
  ON import_batches (user_id, account_id, file_sha256)
  WHERE account_id IS NOT NULL;

ALTER TABLE transactions
  ADD CONSTRAINT transactions_batch_fk
  FOREIGN KEY (import_batch_id) REFERENCES import_batches(id) ON DELETE SET NULL;

-- ---------------------------------------------------------------------
-- Audit. Records that a sensitive row changed and by whom — never the
-- values themselves, so the audit log cannot become a second copy of the
-- payslip it is meant to protect.
-- ---------------------------------------------------------------------

CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  actor       text NOT NULL DEFAULT current_user,
  app_user_id uuid,
  table_name  text NOT NULL,
  row_id      text NOT NULL,
  operation   char(1) NOT NULL CHECK (operation IN ('I','U','D')),
  changed_columns text[]
);

CREATE INDEX audit_log_table_time_idx ON audit_log (table_name, occurred_at DESC);

CREATE OR REPLACE FUNCTION audit_row()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$
DECLARE
  cols text[];
  rid  text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(key) INTO cols
      FROM jsonb_each(to_jsonb(NEW)) n
      WHERE n.value IS DISTINCT FROM (to_jsonb(OLD) -> n.key);
  END IF;
  rid := COALESCE((to_jsonb(COALESCE(NEW, OLD)) ->> 'id'), '(composite)');
  INSERT INTO audit_log (app_user_id, table_name, row_id, operation, changed_columns)
  VALUES (
    NULLIF(current_setting('app.user_id', true), '')::uuid,
    TG_TABLE_NAME, rid, left(TG_OP, 1), cols
  );
  RETURN NULL;
END; $$;

CREATE TRIGGER audit_income_entries AFTER INSERT OR UPDATE OR DELETE ON income_entries
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_accounts AFTER INSERT OR UPDATE OR DELETE ON accounts
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_policies AFTER INSERT OR UPDATE OR DELETE ON policies
  FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_transactions AFTER INSERT OR UPDATE OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION audit_row();

-- ---------------------------------------------------------------------
-- Row-level security. Single-user today, but wired from the start: a bug
-- in one query should not be able to cross a boundary that may exist
-- later, and retrofitting RLS onto a live schema is unpleasant.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION current_app_user() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.user_id', true), '')::uuid;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts','transactions','tax_lots','physical_assets','policies','goals',
    'income_sources','income_schedules','income_entries','tds_credits',
    'advance_tax_payments','foreign_asset_snapshots','tax_documents',
    'target_allocations','networth_snapshots','obligations','import_batches'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I_isolation ON %I USING (user_id = current_app_user()) '
      'WITH CHECK (user_id = current_app_user())', t, t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------
-- Read views. The application never recomputes cost basis by hand.
-- ---------------------------------------------------------------------

-- Open positions, blended across brokers, keyed by instrument.
CREATE VIEW v_positions_by_instrument AS
SELECT
  l.user_id,
  l.instrument_id,
  i.uid,
  i.name,
  i.isin,
  i.kind,
  i.currency,
  SUM(l.qty_remaining)                                        AS quantity,
  SUM(l.qty_remaining * l.cost_per_unit)                      AS cost_basis,
  CASE WHEN SUM(l.qty_remaining) > 0
       THEN SUM(l.qty_remaining * l.cost_per_unit) / SUM(l.qty_remaining)
  END                                                          AS avg_cost,
  COUNT(DISTINCT l.account_id)                                 AS broker_count,
  MIN(l.opened_on)                                             AS first_opened
FROM tax_lots l
JOIN instruments i ON i.id = l.instrument_id
WHERE l.qty_remaining > 0
GROUP BY l.user_id, l.instrument_id, i.uid, i.name, i.isin, i.kind, i.currency;

COMMENT ON VIEW v_positions_by_instrument IS
  'The blended average cost the spreadsheet could not produce: L&T held 3 '
  'units at one broker and 10 at another is one position, not two rows.';

-- The same lots pivoted by custodian.
CREATE VIEW v_positions_by_account AS
SELECT
  l.user_id,
  l.account_id,
  a.label                                        AS account_label,
  inst.name                                      AS institution,
  a.kind                                         AS account_kind,
  COUNT(*) FILTER (WHERE l.qty_remaining > 0)    AS open_positions,
  SUM(l.qty_remaining * l.cost_per_unit)         AS cost_basis
FROM tax_lots l
JOIN accounts a     ON a.id = l.account_id
JOIN institutions inst ON inst.id = a.institution_id
WHERE l.qty_remaining > 0
GROUP BY l.user_id, l.account_id, a.label, inst.name, a.kind;

-- Instruments held at more than one broker.
CREATE VIEW v_split_positions AS
SELECT user_id, instrument_id, uid, name, isin, quantity, avg_cost, broker_count
FROM v_positions_by_instrument
WHERE broker_count > 1;

-- Latest balance per account, from the snapshot series.
CREATE VIEW v_account_latest_balance AS
SELECT DISTINCT ON (account_id)
  account_id, as_of, balance, currency, source
FROM account_snapshots
ORDER BY account_id, as_of DESC;

-- Accounts that need attention, with the reason as data rather than a
-- string assembled in the UI.
CREATE VIEW v_account_attention AS
SELECT
  a.id AS account_id,
  a.user_id,
  a.label,
  a.purpose,
  a.purpose_type,
  b.balance,
  a.balance_floor,
  a.balance_target,
  CASE
    WHEN a.status = 'DORMANT' THEN 'DORMANT'
    WHEN a.purpose_type = 'OPERATING' AND b.balance < a.balance_floor THEN 'BELOW_FLOOR'
    WHEN a.purpose_type = 'ACCUMULATING' AND b.balance < a.balance_target THEN 'BELOW_TARGET'
  END AS reason,
  CASE
    WHEN a.purpose_type = 'OPERATING'    THEN a.balance_floor  - b.balance
    WHEN a.purpose_type = 'ACCUMULATING' THEN a.balance_target - b.balance
  END AS shortfall
FROM accounts a
LEFT JOIN v_account_latest_balance b ON b.account_id = a.id
WHERE a.status <> 'CLOSED'
  AND (a.status = 'DORMANT'
       OR (a.purpose_type = 'OPERATING'    AND b.balance < a.balance_floor)
       OR (a.purpose_type = 'ACCUMULATING' AND b.balance < a.balance_target));

COMMENT ON VIEW v_account_attention IS
  'BELOW_FLOOR is a problem; BELOW_TARGET is the normal state of a goal in '
  'progress. The spreadsheet used one column for both and could not tell '
  'an overdrawn account from a savings goal at 79%.';

-- One calendar: money in from maturities and schedules, money out from
-- obligations. Same shape of object, so one query serves the whole tab.
CREATE VIEW v_calendar AS
SELECT user_id, 'IN'::text AS direction, 'MATURITY'::text AS event_kind,
       label, matures_on AS due_on, maturity_value AS amount, currency
FROM accounts
WHERE matures_on IS NOT NULL AND status = 'ACTIVE'
UNION ALL
SELECT s.user_id, 'IN', 'INTEREST', s.label, p.due_on, p.amount, p.currency
FROM schedule_payments p
JOIN income_schedules s ON s.id = p.schedule_id
WHERE p.status = 'SCHEDULED'
UNION ALL
SELECT user_id, 'OUT', kind::text, label, due_on, amount, currency
FROM obligations
WHERE completed_on IS NULL;

-- Allocation actual vs target, on the effective-dated targets.
CREATE VIEW v_allocation_drift AS
WITH holdings AS (
  SELECT l.user_id,
         CASE i.kind
           WHEN 'MUTUAL_FUND' THEN 'MUTUAL_FUNDS'::asset_class
           WHEN 'CRYPTO'      THEN 'CRYPTO'::asset_class
           WHEN 'SGB'         THEN 'BONDS'::asset_class
           WHEN 'BOND'        THEN 'BONDS'::asset_class
           ELSE 'EQUITY_IN'::asset_class
         END AS category,
         SUM(l.qty_remaining * COALESCE(lp.price, l.cost_per_unit)) AS value
  FROM tax_lots l
  JOIN instruments i     ON i.id = l.instrument_id
  LEFT JOIN latest_prices lp ON lp.instrument_id = l.instrument_id
  WHERE l.qty_remaining > 0
  GROUP BY 1, 2
), totals AS (
  SELECT user_id, SUM(value) AS total FROM holdings GROUP BY user_id
)
SELECT h.user_id, h.category, h.value,
       round(h.value / NULLIF(t.total, 0) * 100, 4) AS actual_pct,
       ta.target_pct,
       round(h.value / NULLIF(t.total, 0) * 100, 4) - ta.target_pct AS drift_pp,
       round((round(h.value / NULLIF(t.total, 0) * 100, 4) - ta.target_pct)
             / 100 * t.total, 2) AS drift_amount
FROM holdings h
JOIN totals t ON t.user_id = h.user_id
LEFT JOIN target_allocations ta
  ON ta.user_id = h.user_id AND ta.category = h.category
 AND ta.valid @> CURRENT_DATE;
