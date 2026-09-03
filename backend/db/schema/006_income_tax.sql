-- =====================================================================
-- Super Money — 006 · Income, generated schedules, tax
--
-- The central rule here: an income entry is either something you logged
-- by hand, or something a schedule posted for you — and a schedule
-- payment can post exactly once. That single unique constraint is what
-- prevents the duplicate-coupon bug, where you hand-enter interest for a
-- bond that already posted it and nothing catches it because both rows
-- look legitimate.
-- =====================================================================

CREATE TABLE income_sources (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          income_kind NOT NULL,
  payer_name    text NOT NULL,
  payer_tan     text,
  tds_section   text,
  is_exempt     boolean NOT NULL DEFAULT false,
  exemption_ref text,
  is_active     boolean NOT NULL DEFAULT true,

  -- TAN is 4 letters, 5 digits, 1 letter.
  CONSTRAINT source_tan_shape CHECK (payer_tan IS NULL OR payer_tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  CONSTRAINT source_tds_section CHECK (
    tds_section IS NULL OR tds_section IN ('192','193','194','194A','194J','194S','195')
  ),
  CONSTRAINT source_exemption_ref CHECK (
    NOT is_exempt OR exemption_ref IS NOT NULL
  )
);

-- ---------------------------------------------------------------------
-- income_schedules — the rule. Log the instrument once and its whole
-- payment stream is derivable: principal, rate, frequency, tenure.
-- ---------------------------------------------------------------------

CREATE TABLE income_schedules (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id    uuid REFERENCES accounts(id) ON DELETE CASCADE,
  instrument_id uuid REFERENCES instruments(id) ON DELETE CASCADE,
  source_id     uuid REFERENCES income_sources(id) ON DELETE SET NULL,

  label         text NOT NULL,
  basis_amount  money_amt NOT NULL CHECK (basis_amount > 0),
  rate          rate_pct NOT NULL,
  frequency     schedule_frequency NOT NULL,
  currency      ccy NOT NULL REFERENCES currencies(code),
  first_due_on  date NOT NULL,
  last_due_on   date,
  is_exempt     boolean NOT NULL DEFAULT false,

  -- Accrual is not receipt. A cumulative FD accrues yearly but pays once
  -- at maturity; conflating them declares interest in the wrong year.
  accrues_annually boolean NOT NULL DEFAULT false,

  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT schedule_has_a_parent CHECK (
    account_id IS NOT NULL OR instrument_id IS NOT NULL
  ),
  CONSTRAINT schedule_dates_ordered CHECK (
    last_due_on IS NULL OR last_due_on >= first_due_on
  ),
  CONSTRAINT schedule_maturity_needs_end CHECK (
    frequency <> 'ON_MATURITY' OR last_due_on IS NOT NULL
  )
);

CREATE INDEX income_schedules_active_idx ON income_schedules (user_id)
  WHERE is_active;

COMMENT ON TABLE income_schedules IS
  'Four fields generate a whole payment stream: a Post Office MIS becomes '
  '12 rows a year, an SGB 2, a cumulative FD 1 at maturity. Rate changes '
  'are versioned in interest_rates so a change regenerates FUTURE payments '
  'without rewriting posted ones.';

-- ---------------------------------------------------------------------
-- schedule_payments — the generated occurrences. Exist as SCHEDULED
-- projections first, and become POSTED on their date. That single state
-- change is what lets the FY summary answer both "what have I earned"
-- and "what will I earn" from one table.
-- ---------------------------------------------------------------------

CREATE TABLE schedule_payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  schedule_id  uuid NOT NULL REFERENCES income_schedules(id) ON DELETE CASCADE,
  due_on       date NOT NULL,
  amount       money_amt NOT NULL CHECK (amount >= 0),
  currency     ccy NOT NULL REFERENCES currencies(code),
  status       payment_status NOT NULL DEFAULT 'SCHEDULED',
  posted_on    date,

  -- A generated payment is a prediction. When the bank credits something
  -- different, the actual wins and the variance is worth surfacing —
  -- it is usually TDS that was not modelled.
  actual_amount money_amt CHECK (actual_amount IS NULL OR actual_amount >= 0),
  variance      money_amt GENERATED ALWAYS AS (
                  CASE WHEN actual_amount IS NULL THEN NULL
                       ELSE actual_amount - amount END) STORED,

  fy           text GENERATED ALWAYS AS (indian_fy(due_on)) STORED,

  CONSTRAINT payment_unique_per_due UNIQUE (schedule_id, due_on),
  CONSTRAINT payment_posted_pair CHECK (
    (status = 'POSTED') = (posted_on IS NOT NULL)
  )
);

CREATE INDEX schedule_payments_due_idx ON schedule_payments (due_on)
  WHERE status = 'SCHEDULED';
CREATE INDEX schedule_payments_fy_idx ON schedule_payments (fy, status);

-- ---------------------------------------------------------------------
-- income_entries — the ledger of what actually arrived.
--
-- Gross and TDS are encrypted at the column. Net worth leaking is
-- embarrassing; a payslip leaking is a different category, and the key
-- lives outside the database precisely so a stolen dump is not one.
-- ---------------------------------------------------------------------

CREATE TABLE income_entries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_id     uuid REFERENCES income_sources(id) ON DELETE SET NULL,

  origin        income_origin NOT NULL,
  -- Set only for DERIVED entries. The unique index below is the guard
  -- against a schedule payment posting twice.
  schedule_payment_id uuid REFERENCES schedule_payments(id) ON DELETE RESTRICT,

  kind          income_kind NOT NULL,
  payer_name    text NOT NULL,
  received_on   date NOT NULL,

  gross_ct      bytea NOT NULL,
  tds_ct        bytea,
  tds_section   text,
  currency      ccy NOT NULL REFERENCES currencies(code),

  -- Reimbursements are received but not earned: they belong in the log
  -- for bank reconciliation and out of the tax number. This is a
  -- per-entry flag, not a property of the kind, because PPF interest is
  -- real income that happens to be exempt.
  is_taxable    boolean NOT NULL,
  exemption_ref text,

  fy            text GENERATED ALWAYS AS (indian_fy(received_on)) STORED,
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT income_origin_link CHECK (
    (origin = 'DERIVED' AND schedule_payment_id IS NOT NULL) OR
    (origin = 'MANUAL'  AND schedule_payment_id IS NULL)
  ),
  CONSTRAINT income_tds_pair CHECK (
    (tds_ct IS NULL AND tds_section IS NULL) OR (tds_ct IS NOT NULL AND tds_section IS NOT NULL)
  ),
  CONSTRAINT income_tds_section_valid CHECK (
    tds_section IS NULL OR tds_section IN ('192','193','194','194A','194J','194S','195')
  ),
  CONSTRAINT income_exempt_has_ref CHECK (is_taxable OR exemption_ref IS NOT NULL),
  CONSTRAINT income_not_future CHECK (received_on <= CURRENT_DATE + 1)
);

-- THE constraint. A generated payment can become an income entry exactly
-- once, so a coupon cannot be booked twice however it is re-imported.
CREATE UNIQUE INDEX income_entries_one_per_payment
  ON income_entries (schedule_payment_id) WHERE schedule_payment_id IS NOT NULL;

CREATE INDEX income_entries_fy_idx   ON income_entries (user_id, fy, kind);
CREATE INDEX income_entries_date_idx ON income_entries (user_id, received_on DESC);

-- ---------------------------------------------------------------------
-- tds_credits — what Form 26AS will show, assembled before it does.
-- ---------------------------------------------------------------------

CREATE TABLE tds_credits (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  deductor_name  text NOT NULL,
  deductor_tan   text NOT NULL,
  section        text NOT NULL,
  fy             text NOT NULL,
  quarter        smallint NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  amount_ct      bytea NOT NULL,
  matched_to_26as boolean NOT NULL DEFAULT false,
  matched_on     date,

  CONSTRAINT tds_tan_shape CHECK (deductor_tan ~ '^[A-Z]{4}[0-9]{5}[A-Z]$'),
  CONSTRAINT tds_section_valid CHECK (section IN ('192','193','194','194A','194J','194S','195')),
  CONSTRAINT tds_fy_shape CHECK (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT tds_matched_pair CHECK (matched_to_26as = (matched_on IS NOT NULL)),
  CONSTRAINT tds_unique_per_quarter UNIQUE (user_id, deductor_tan, section, fy, quarter)
);

-- ---------------------------------------------------------------------
-- Tax configuration as data. Rates change with every Budget; keeping
-- them in a versioned table means last year's return still computes with
-- last year's rules.
-- ---------------------------------------------------------------------

CREATE TABLE tax_parameters (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  fy          text NOT NULL,
  regime      text NOT NULL CHECK (regime IN ('OLD','NEW','BOTH')),
  key         text NOT NULL,
  value       NUMERIC(20,6) NOT NULL,
  unit        text NOT NULL CHECK (unit IN ('PCT','AMOUNT','DAYS')),
  note        text,
  CONSTRAINT tax_param_fy_shape CHECK (fy ~ '^[0-9]{4}-[0-9]{2}$'),
  CONSTRAINT tax_param_unique UNIQUE (fy, regime, key)
);

COMMENT ON TABLE tax_parameters IS
  'Every threshold and rate the tax view uses. Nothing in application code '
  'may hardcode a tax number — if it changes in a Budget, it changes here '
  'and historic years keep computing correctly.';

-- Advance tax instalments are CUMULATIVE, which is the part people get
-- wrong into s.234C interest.
CREATE TABLE advance_tax_schedule (
  fy             text NOT NULL,
  instalment_no  smallint NOT NULL CHECK (instalment_no BETWEEN 1 AND 4),
  due_on         date NOT NULL,
  cumulative_pct pct NOT NULL CHECK (cumulative_pct > 0 AND cumulative_pct <= 100),
  PRIMARY KEY (fy, instalment_no),
  CONSTRAINT adv_fy_shape CHECK (fy ~ '^[0-9]{4}-[0-9]{2}$')
);

CREATE TABLE advance_tax_payments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fy            text NOT NULL,
  instalment_no smallint NOT NULL CHECK (instalment_no BETWEEN 1 AND 4),
  paid_on       date NOT NULL,
  amount_ct     bytea NOT NULL,
  challan_ref   text,
  CONSTRAINT adv_pay_unique UNIQUE (user_id, fy, instalment_no)
);

-- ---------------------------------------------------------------------
-- foreign_asset_snapshots — Schedule FA runs on the CALENDAR year while
-- everything else here is Apr–Mar. Two clocks in one return is the
-- classic slip, so the calendar-year one gets its own table with its own
-- column name and a constraint pinning it to 31 December.
-- ---------------------------------------------------------------------

CREATE TABLE foreign_asset_snapshots (
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  calendar_year  int NOT NULL,
  account_id     uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  as_of          date NOT NULL,
  closing_value  money_amt NOT NULL CHECK (closing_value >= 0),
  peak_value     money_amt NOT NULL CHECK (peak_value >= 0),
  currency       ccy NOT NULL REFERENCES currencies(code),
  inr_value      money_amt NOT NULL,
  fx_rate_used   NUMERIC(20,10) NOT NULL CHECK (fx_rate_used > 0),

  PRIMARY KEY (user_id, calendar_year, account_id),
  CONSTRAINT fa_as_of_is_31_dec CHECK (
    EXTRACT(MONTH FROM as_of) = 12 AND EXTRACT(DAY FROM as_of) = 31
    AND EXTRACT(YEAR FROM as_of) = calendar_year
  ),
  CONSTRAINT fa_peak_ge_closing CHECK (peak_value >= closing_value)
);

COMMENT ON TABLE foreign_asset_snapshots IS
  'Schedule FA reports foreign assets as at 31 December — a calendar year, '
  'not the Apr–Mar financial year used everywhere else. The CHECK pins the '
  'date so the two clocks can never be interchanged by a careless writer. '
  'Disclosure is not value-gated: a small holding is reported the same as '
  'a large one.';

-- ---------------------------------------------------------------------
-- tax_documents — what arrives when, and what you file.
-- ---------------------------------------------------------------------

CREATE TABLE tax_documents (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doc_type     text NOT NULL CHECK (doc_type IN (
                 'FORM16','FORM26AS','AIS','TIS','INTEREST_CERT','BROKER_PNL',
                 'FORM67','SCHEDULE_FA','ITR','CAS')),
  period_label text NOT NULL,      -- 'FY 2026-27' or 'CY 2026'
  uses_calendar_year boolean NOT NULL DEFAULT false,
  source       text NOT NULL,
  due_on       date,
  received_on  date,
  status       text NOT NULL CHECK (status IN ('PENDING','RECEIVED','LIVE','BLOCKING','FILED')),
  file_ref     text,

  -- Form 67 must be filed on or before the ITR due date; a day late and
  -- the foreign tax credit is forfeited outright. Schedule FA is keyed to
  -- a calendar year. Both facts are encoded rather than remembered.
  CONSTRAINT doc_fa_is_calendar CHECK (
    doc_type <> 'SCHEDULE_FA' OR uses_calendar_year = true
  ),
  CONSTRAINT doc_form67_has_due CHECK (
    doc_type <> 'FORM67' OR due_on IS NOT NULL
  ),
  CONSTRAINT doc_received_pair CHECK (
    status NOT IN ('RECEIVED','FILED') OR received_on IS NOT NULL
  )
);

CREATE INDEX tax_documents_due_idx ON tax_documents (user_id, due_on)
  WHERE status IN ('PENDING','BLOCKING');
