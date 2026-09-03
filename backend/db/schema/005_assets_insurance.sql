-- =====================================================================
-- Super Money — 005 · Physical assets, obligations, insurance
--
-- Everything here is deliberately OUTSIDE the allocation targets. A
-- depreciating car in the rebalancing denominator moves every other
-- sleeve's percentage, and the schema says so rather than trusting a
-- convention.
-- =====================================================================

CREATE TABLE physical_assets (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind             physical_asset_kind NOT NULL,
  name             text NOT NULL,
  acquired_on      date NOT NULL,
  acquisition_cost money_amt NOT NULL CHECK (acquisition_cost >= 0),
  currency         ccy NOT NULL REFERENCES currencies(code),
  method           valuation_method NOT NULL,

  -- Not a column the application may set to true. Physical assets are
  -- never part of the investable base.
  is_investable    boolean NOT NULL DEFAULT false,

  disposed_on      date,
  disposal_value   money_amt,
  created_at       timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT physical_never_investable CHECK (is_investable = false),
  CONSTRAINT physical_disposal_pair CHECK (
    (disposed_on IS NULL) = (disposal_value IS NULL)
  ),
  CONSTRAINT physical_disposal_after CHECK (
    disposed_on IS NULL OR disposed_on >= acquired_on
  ),
  CONSTRAINT physical_acquired_not_future CHECK (acquired_on <= CURRENT_DATE)
);

CREATE INDEX physical_assets_user_idx ON physical_assets (user_id, kind)
  WHERE disposed_on IS NULL;

-- One-to-one extension. Engine and chassis numbers get the same
-- encryption as account numbers — there is no operational need to see
-- them in full.
CREATE TABLE vehicle_details (
  asset_id          uuid PRIMARY KEY REFERENCES physical_assets(id) ON DELETE CASCADE,
  registration_no   text NOT NULL,
  make              text NOT NULL,
  model             text NOT NULL,
  variant           text,
  manufacture_year  smallint NOT NULL,
  fuel              text,
  ex_showroom_price money_amt NOT NULL CHECK (ex_showroom_price > 0),
  engine_no_ct      bytea,
  chassis_no_ct     bytea,
  first_registered  date NOT NULL,
  rc_valid_till     date NOT NULL,

  CONSTRAINT vehicle_year_sane CHECK (manufacture_year BETWEEN 1950 AND 2100),
  -- A private vehicle's RC runs 15 years from first registration.
  CONSTRAINT vehicle_rc_term CHECK (
    rc_valid_till > first_registered
    AND rc_valid_till <= first_registered + INTERVAL '15 years 1 month'
  ),
  CONSTRAINT vehicle_reg_unique UNIQUE (registration_no)
);

-- IRDAI depreciation slab, as data rather than as code. The slab is the
-- basis for a vehicle's Insured Declared Value, and IRDAI prescribes no
-- rate past five years — that row is deliberately NULL, which is what
-- forces the valuation method to switch to QUOTE.
CREATE TABLE idv_depreciation_slab (
  age_from_months smallint PRIMARY KEY,
  age_to_months   smallint,
  depreciation_pct pct,
  note            text,
  CONSTRAINT slab_range_ordered CHECK (age_to_months IS NULL OR age_to_months > age_from_months)
);

INSERT INTO idv_depreciation_slab VALUES
  (0,   6,    5,    'up to 6 months'),
  (6,   12,   15,   '6 months to 1 year'),
  (12,  24,   20,   '1 to 2 years'),
  (24,  36,   30,   '2 to 3 years'),
  (36,  48,   40,   '3 to 4 years'),
  (48,  60,   50,   '4 to 5 years'),
  (60,  NULL, NULL, 'over 5 years — not prescribed; agreed with the insurer');

-- Append-only valuation series, same pattern as account_snapshots.
CREATE TABLE asset_valuations (
  asset_id   uuid NOT NULL REFERENCES physical_assets(id) ON DELETE CASCADE,
  as_of      date NOT NULL,
  value      money_amt NOT NULL CHECK (value >= 0),
  currency   ccy NOT NULL REFERENCES currencies(code),
  method     valuation_method NOT NULL,
  source_ref text,
  PRIMARY KEY (asset_id, as_of),
  CONSTRAINT asset_val_not_future CHECK (as_of <= CURRENT_DATE)
);

-- ---------------------------------------------------------------------
-- Insurance
-- ---------------------------------------------------------------------

CREATE TABLE policies (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind                policy_kind NOT NULL,
  insurer             text NOT NULL,
  name                text NOT NULL,
  policy_no_ct        bytea,
  policy_no_last4     last4,

  sum_assured         money_amt NOT NULL CHECK (sum_assured > 0),
  premium             money_amt NOT NULL CHECK (premium >= 0),
  premium_frequency   schedule_frequency NOT NULL,
  currency            ccy NOT NULL REFERENCES currencies(code),

  start_date          date NOT NULL,
  end_date            date,
  renewal_date        date,

  nominee_name        text,
  nominee_updated_on  date,
  nominee_state       nominee_state NOT NULL DEFAULT 'NONE',

  -- 80C for life premiums, 80D for health. Old regime only.
  deduction_section   text CHECK (deduction_section IN ('80C','80D')),

  -- Motor policies attach to the vehicle they cover; its IDV is both the
  -- premium basis and the asset's valuation mark.
  linked_asset_id     uuid REFERENCES physical_assets(id) ON DELETE SET NULL,

  is_employer_provided boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT policy_dates_ordered CHECK (
    (end_date IS NULL OR end_date > start_date) AND
    (renewal_date IS NULL OR renewal_date >= start_date)
  ),

  -- A motor policy must name the vehicle; nothing else may.
  CONSTRAINT policy_motor_links_asset CHECK (
    (kind = 'MOTOR') = (linked_asset_id IS NOT NULL)
  ),

  -- Term life and motor have no surrender value, so they must not claim
  -- a deduction section that implies a savings component being tracked.
  CONSTRAINT policy_deduction_matches_kind CHECK (
    deduction_section IS NULL
    OR (deduction_section = '80C' AND kind IN ('TERM_LIFE','ENDOWMENT','ULIP'))
    OR (deduction_section = '80D' AND kind = 'HEALTH')
  ),

  -- Employer-provided cover has no premium you pay and no deduction you claim.
  CONSTRAINT policy_employer_no_premium CHECK (
    NOT is_employer_provided OR (premium = 0 AND deduction_section IS NULL)
  ),

  CONSTRAINT policy_nominee_state_consistent CHECK (
    (nominee_state = 'SET'   AND nominee_name IS NOT NULL AND nominee_updated_on IS NOT NULL) OR
    (nominee_state = 'STALE' AND nominee_name IS NOT NULL) OR
    (nominee_state IN ('NONE','NOT_APPLICABLE'))
  )
);

CREATE INDEX policies_renewal_idx ON policies (user_id, renewal_date)
  WHERE renewal_date IS NOT NULL;

COMMENT ON TABLE policies IS
  'Most policies are not assets — term cover has no value until it pays '
  'out. Only ENDOWMENT and ULIP carry a surrender value, tracked as a '
  'series in policy_valuations and counted in net worth as protection.';

-- Surrender value over time. Only for policies that legitimately have one;
-- enforced so a term policy can never acquire a phantom asset value.
CREATE TABLE policy_valuations (
  policy_id       uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  as_of           date NOT NULL,
  surrender_value money_amt NOT NULL CHECK (surrender_value >= 0),
  currency        ccy NOT NULL REFERENCES currencies(code),
  source_ref      text,
  PRIMARY KEY (policy_id, as_of)
);

CREATE OR REPLACE FUNCTION check_policy_has_surrender_value()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE k policy_kind;
BEGIN
  SELECT kind INTO k FROM policies WHERE id = NEW.policy_id;
  IF k NOT IN ('ENDOWMENT','ULIP') THEN
    RAISE EXCEPTION
      'a % policy has no surrender value and cannot be valued as an asset', k
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER policy_valuations_kind_guard
  BEFORE INSERT OR UPDATE ON policy_valuations
  FOR EACH ROW EXECUTE FUNCTION check_policy_has_surrender_value();

CREATE TABLE claims (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id       uuid NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
  claimed_on      date NOT NULL,
  amount_claimed  money_amt NOT NULL CHECK (amount_claimed > 0),
  amount_settled  money_amt CHECK (amount_settled >= 0),
  settled_on      date,
  status          text NOT NULL CHECK (status IN ('OPEN','SETTLED','REJECTED','WITHDRAWN')),
  note            text,
  CONSTRAINT claim_settlement_pair CHECK (
    (status = 'SETTLED') = (amount_settled IS NOT NULL AND settled_on IS NOT NULL)
  ),
  CONSTRAINT claim_settled_after CHECK (settled_on IS NULL OR settled_on >= claimed_on)
);

-- ---------------------------------------------------------------------
-- Obligations — money out. Insurance renewals, PUC, RC, servicing and
-- advance tax on ONE calendar with maturities, because they are the same
-- shape of object: a dated amount attached to something you own.
-- ---------------------------------------------------------------------

CREATE TABLE obligations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        obligation_kind NOT NULL,
  label       text NOT NULL,
  asset_id    uuid REFERENCES physical_assets(id) ON DELETE CASCADE,
  policy_id   uuid REFERENCES policies(id) ON DELETE CASCADE,
  due_on      date NOT NULL,
  amount      money_amt CHECK (amount IS NULL OR amount >= 0),
  currency    ccy REFERENCES currencies(code),
  valid_from  date,
  valid_to    date,
  completed_on date,
  note        text,

  CONSTRAINT obligation_amount_currency_pair CHECK (
    (amount IS NULL) = (currency IS NULL)
  ),
  CONSTRAINT obligation_validity_ordered CHECK (
    valid_to IS NULL OR valid_from IS NULL OR valid_to > valid_from
  ),
  -- An obligation hangs off exactly one thing, or off nothing (advance tax).
  CONSTRAINT obligation_single_parent CHECK (
    (asset_id IS NOT NULL)::int + (policy_id IS NOT NULL)::int <= 1
  ),
  CONSTRAINT obligation_tax_has_no_parent CHECK (
    kind <> 'ADVANCE_TAX' OR (asset_id IS NULL AND policy_id IS NULL)
  )
);

CREATE INDEX obligations_calendar_idx ON obligations (user_id, due_on)
  WHERE completed_on IS NULL;
