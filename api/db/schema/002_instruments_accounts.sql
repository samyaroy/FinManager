-- =====================================================================
-- Super Money — 002 · Instrument identity and accounts
-- =====================================================================

-- ---------------------------------------------------------------------
-- instruments — the security master. Every row has exactly one stable
-- primary identifier (uid), because that is what lets the same holding
-- at two brokers be recognised as one instrument.
--
--   ISIN:INE018A01030   security with an ISO 6166 identifier
--   CG:bitcoin          crypto — no ISIN exists for spot coins
--   INTERNAL:FD-HDFC-5507   deposits, PPF, cash — no market identifier
-- ---------------------------------------------------------------------

CREATE TABLE instruments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uid           text NOT NULL,
  kind          instrument_kind NOT NULL,
  legal_form    legal_form NOT NULL,
  name          text NOT NULL,
  isin          char(12),
  currency      ccy NOT NULL REFERENCES currencies(code),
  exchange      text,
  sector        text,
  country       char(2),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT instruments_uid_unique UNIQUE (uid),

  -- uid must be a recognised namespace, and must agree with the ISIN column.
  CONSTRAINT instruments_uid_shape CHECK (
    uid ~ '^(ISIN:[A-Z]{2}[A-Z0-9]{9}[0-9]|CG:[a-z0-9][a-z0-9-]*|INTERNAL:[A-Z0-9][A-Z0-9._-]*)$'
  ),
  CONSTRAINT instruments_uid_matches_isin CHECK (
    (isin IS NULL     AND uid NOT LIKE 'ISIN:%') OR
    (isin IS NOT NULL AND uid = 'ISIN:' || isin)
  ),

  -- Canonical uppercase AND a valid ISO 6166 check digit. An importer
  -- cannot write a transposed ISIN, however convincing it looks.
  CONSTRAINT instruments_isin_canonical CHECK (
    isin IS NULL OR isin_is_canonical(isin)
  ),

  -- Spot crypto is outside ISO 6166 by definition; asserting it here stops
  -- a well-meaning importer inventing one.
  CONSTRAINT instruments_crypto_has_no_isin CHECK (
    kind <> 'CRYPTO' OR isin IS NULL
  ),

  -- An Indian MF scheme ISIN starts INF; a company share starts INE.
  -- This is what catches an ETF being filed as a company share.
  CONSTRAINT instruments_in_prefix_matches_form CHECK (
    isin IS NULL OR left(isin, 2) <> 'IN' OR
    (left(isin, 3) = 'INF' AND legal_form = 'MF_SCHEME')   OR
    (left(isin, 3) = 'INE' AND legal_form IN ('COMPANY_SHARE','CORPORATE_DEBT','TRUST_UNIT')) OR
    (left(isin, 3) = 'IN0' AND legal_form = 'GOVT_SECURITY')
  )
);

-- Partial unique: two instruments can never claim the same ISIN, but any
-- number of instruments may legitimately have none.
CREATE UNIQUE INDEX instruments_isin_unique
  ON instruments (isin) WHERE isin IS NOT NULL;

CREATE INDEX instruments_kind_active_idx ON instruments (kind) WHERE is_active;

CREATE TRIGGER instruments_touch BEFORE UPDATE ON instruments
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

COMMENT ON COLUMN instruments.legal_form IS
  'What the instrument legally IS. Deliberately separate from how it is '
  'classified in the portfolio: an SBI Nifty Bank ETF trades on the NSE but '
  'is legally an MF scheme (INF ISIN) with both an exchange price and a NAV.';

-- ---------------------------------------------------------------------
-- instrument_identifiers — the mapping layer that makes multi-provider
-- price fetching maintainable. Without it, symbol translation ends up
-- hardcoded inside fetchers and dies at the third provider.
-- ---------------------------------------------------------------------

CREATE TABLE instrument_identifiers (
  instrument_id uuid NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  provider      price_source NOT NULL,
  external_id   text NOT NULL,
  is_primary    boolean NOT NULL DEFAULT true,
  PRIMARY KEY (instrument_id, provider),
  CONSTRAINT ident_external_id_nonblank CHECK (btrim(external_id) <> '')
);

-- One provider symbol maps to at most one instrument. Prevents two rows
-- both claiming 'RELIANCE.NS' and silently splitting a position.
CREATE UNIQUE INDEX instrument_identifiers_provider_ext_unique
  ON instrument_identifiers (provider, external_id);

-- ---------------------------------------------------------------------
-- institutions — banks, brokers, AMCs, exchanges.
-- ---------------------------------------------------------------------

CREATE TABLE institutions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  platform_kind platform_kind NOT NULL,
  country       char(2) NOT NULL DEFAULT 'IN',
  is_active     boolean NOT NULL DEFAULT true,
  CONSTRAINT institutions_name_unique UNIQUE (name)
);

-- ---------------------------------------------------------------------
-- accounts — every place money or securities sit.
--
-- Identifiers are encrypted at the column with pgcrypto; only the last
-- four digits are stored in the clear, because that is all the UI needs.
-- There is deliberately NO cvv column and never will be: a CVV must not
-- be stored by anyone, and the absence is a design decision, not an
-- oversight.
-- ---------------------------------------------------------------------

CREATE TABLE accounts (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  institution_id    uuid NOT NULL REFERENCES institutions(id),
  parent_account_id uuid REFERENCES accounts(id),

  kind              account_kind NOT NULL,
  label             text NOT NULL,
  currency          ccy NOT NULL REFERENCES currencies(code),

  -- masked + encrypted identifiers
  number_last4      last4,
  number_ct         bytea,
  ifsc_ct           bytea,
  cif_ct            bytea,
  folio_ct          bytea,
  bo_id_ct          bytea,
  branch            text,

  depository        depository,
  bo_id_last4       last4,

  holder            holder_type NOT NULL DEFAULT 'FIRST',
  status            account_status NOT NULL DEFAULT 'ACTIVE',

  -- The sheet's "Purpose" and "Maintain Balance Level", disambiguated.
  purpose           text,
  purpose_type      purpose_type NOT NULL DEFAULT 'NONE',
  balance_floor     money_amt,      -- OPERATING: must not fall below
  balance_target    money_amt,      -- ACCUMULATING: working toward

  opened_on         date,
  matures_on        date,
  closed_on         date,

  -- deposit terms, present only for deposit-like accounts
  principal         money_amt,
  interest_rate     rate_pct,
  payout_frequency  schedule_frequency,
  maturity_value    money_amt,

  -- credit lines
  credit_limit      money_amt,

  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),

  -- ---- integrity ----

  CONSTRAINT accounts_no_self_parent CHECK (id <> parent_account_id),

  CONSTRAINT accounts_dates_ordered CHECK (
    (matures_on IS NULL OR opened_on IS NULL OR matures_on > opened_on) AND
    (closed_on  IS NULL OR opened_on IS NULL OR closed_on >= opened_on)
  ),

  -- A floor belongs to an operating account, a target to an accumulating
  -- one. Storing both on the same row is what made the sheet ambiguous.
  CONSTRAINT accounts_purpose_thresholds CHECK (
    (purpose_type = 'OPERATING'    AND balance_target IS NULL) OR
    (purpose_type = 'ACCUMULATING' AND balance_floor  IS NULL) OR
    (purpose_type = 'NONE'         AND balance_floor IS NULL AND balance_target IS NULL)
  ),

  CONSTRAINT accounts_thresholds_positive CHECK (
    (balance_floor  IS NULL OR balance_floor  >= 0) AND
    (balance_target IS NULL OR balance_target >  0)
  ),

  -- Demat accounts have a depository; nothing else does.
  CONSTRAINT accounts_depository_iff_demat CHECK (
    (kind = 'DEMAT') = (depository IS NOT NULL)
  ),

  -- Deposits must carry the four fields their income schedule is
  -- generated from. This is what makes "log it once" possible.
  CONSTRAINT accounts_deposit_terms_complete CHECK (
    kind NOT IN ('FIXED_DEPOSIT','RECURRING_DEPOSIT','POST_OFFICE_MIS')
    OR (principal IS NOT NULL AND interest_rate IS NOT NULL
        AND payout_frequency IS NOT NULL AND matures_on IS NOT NULL)
  ),

  CONSTRAINT accounts_credit_limit_iff_card CHECK (
    (kind = 'CREDIT_CARD') = (credit_limit IS NOT NULL)
  ),

  CONSTRAINT accounts_closed_has_date CHECK (
    (status = 'CLOSED') = (closed_on IS NOT NULL)
  )
);

-- CDSL BO IDs are 16 numeric digits; NSDL demat IDs are 'IN' + 14 digits.
-- Enforced on the plaintext at write time via a BEFORE trigger, since the
-- stored value is ciphertext and cannot be pattern-matched.
CREATE OR REPLACE FUNCTION check_bo_id_shape()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plain text;
BEGIN
  IF NEW.bo_id_ct IS NULL OR NEW.depository IS NULL THEN
    RETURN NEW;
  END IF;
  plain := sm_decrypt(NEW.bo_id_ct);
  IF NEW.depository = 'CDSL' AND plain !~ '^[0-9]{16}$' THEN
    RAISE EXCEPTION 'CDSL BO ID must be 16 digits (got % chars)', length(plain)
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.depository = 'NSDL' AND plain !~ '^IN[0-9]{14}$' THEN
    RAISE EXCEPTION 'NSDL demat ID must be IN followed by 14 digits'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER accounts_bo_id_shape
  BEFORE INSERT OR UPDATE OF bo_id_ct, depository ON accounts
  FOR EACH ROW EXECUTE FUNCTION check_bo_id_shape();

CREATE TRIGGER accounts_touch BEFORE UPDATE ON accounts
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE INDEX accounts_user_kind_idx ON accounts (user_id, kind)
  WHERE status <> 'CLOSED';
CREATE INDEX accounts_maturity_idx ON accounts (user_id, matures_on)
  WHERE matures_on IS NOT NULL AND status = 'ACTIVE';
CREATE INDEX accounts_parent_idx ON accounts (parent_account_id)
  WHERE parent_account_id IS NOT NULL;

COMMENT ON COLUMN accounts.parent_account_id IS
  'DriveWealth is reached through IndMoney. Without this, "how much is at '
  'IndMoney" has two defensible answers and you get a different one each ask.';

COMMENT ON TABLE accounts IS
  'No cvv column exists by design. A CVV must never be stored — not '
  'encrypted, not hashed. Cards keep number_last4 only.';
