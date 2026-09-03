-- =====================================================================
-- Super Money — 001 · Foundations
-- Extensions, domains, enums, and the functions constraints depend on.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;    -- column encryption + gen_random_uuid
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- EXCLUDE on (scalar, range)
CREATE EXTENSION IF NOT EXISTS citext;      -- case-insensitive email

-- ---------------------------------------------------------------------
-- Domains. Money is NUMERIC, never FLOAT — a float cost basis is wrong
-- in a way nobody notices until a tax filing.
-- ---------------------------------------------------------------------

-- 14 integer digits + 6 decimals: holds ₹99,999,999,999,999.999999
CREATE DOMAIN money_amt AS NUMERIC(20, 6);

-- 20 integer digits + 18 decimals: covers 8-dp fractional US shares and
-- 18-dp ERC-20 tokens without a future migration.
CREATE DOMAIN qty AS NUMERIC(38, 18);

CREATE DOMAIN pct AS NUMERIC(9, 6)
  CONSTRAINT pct_sane CHECK (VALUE >= -1000 AND VALUE <= 1000);

CREATE DOMAIN rate_pct AS NUMERIC(7, 4)
  CONSTRAINT rate_sane CHECK (VALUE >= 0 AND VALUE <= 100);

CREATE DOMAIN ccy AS CHAR(3)
  CONSTRAINT ccy_shape CHECK (VALUE ~ '^[A-Z]{3}$');

-- Last four digits only. Never the full number, for any account or card.
CREATE DOMAIN last4 AS CHAR(4)
  CONSTRAINT last4_shape CHECK (VALUE ~ '^[0-9X]{4}$');

-- ---------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------

CREATE TYPE instrument_kind AS ENUM (
  'EQUITY','ETF','MUTUAL_FUND','BOND','SGB','REIT','CRYPTO','CASH'
);

-- Legal form is NOT the same as how you think about the asset.
-- An SBI Nifty Bank ETF trades like a stock and is legally a MF scheme.
CREATE TYPE legal_form AS ENUM (
  'COMPANY_SHARE','MF_SCHEME','GOVT_SECURITY','CORPORATE_DEBT',
  'TRUST_UNIT','VIRTUAL_DIGITAL_ASSET','DEPOSIT_CONTRACT','NONE'
);

CREATE TYPE asset_class AS ENUM (
  'SAVINGS','DEPOSITS','BONDS','PPF','MUTUAL_FUNDS',
  'EQUITY_IN','EQUITY_US','EQUITY_AE','CRYPTO','OTHER'
);

CREATE TYPE account_kind AS ENUM (
  'SAVINGS','CURRENT','DEMAT','MF_FOLIO','FIXED_DEPOSIT','RECURRING_DEPOSIT',
  'POST_OFFICE_MIS','PPF','EXCHANGE_WALLET','CREDIT_CARD','LOAN'
);

CREATE TYPE platform_kind AS ENUM (
  'BANK','POST_OFFICE','DEMAT_BROKER','US_BROKER','AMC_DIRECT',
  'BOND_PLATFORM','FD_AGGREGATOR','EXCHANGE_WALLET','CARD_ISSUER','GOVT_PORTAL'
);

CREATE TYPE depository AS ENUM ('CDSL','NSDL');

CREATE TYPE account_status AS ENUM ('ACTIVE','DORMANT','CLOSED','MATURED');

-- The distinction that fixes the sheet's overloaded "maintain balance"
-- column: a floor you must not fall below vs a target you work toward.
CREATE TYPE purpose_type AS ENUM ('OPERATING','ACCUMULATING','NONE');

CREATE TYPE holder_type AS ENUM ('FIRST','SECOND','JOINT');

CREATE TYPE txn_type AS ENUM (
  'BUY','SELL','SIP','DIVIDEND','INTEREST','BONUS','SPLIT',
  'DEPOSIT','WITHDRAWAL','FEE','TAX','TRANSFER_IN','TRANSFER_OUT','REVERSAL'
);

CREATE TYPE price_source AS ENUM (
  'YFINANCE','AMFI','COINGECKO','RBI','IBJA','BROKER','MANUAL','DERIVED'
);

-- How fresh a number is, as data rather than as a UI decision.
CREATE TYPE freshness AS ENUM ('LIVE','DELAYED','EOD','DERIVED','MANUAL');

CREATE TYPE income_kind AS ENUM (
  'SALARY','REIMBURSEMENT','PROFESSIONAL','INTEREST','DIVIDEND',
  'CAPITAL_GAIN','RENT','OTHER'
);

CREATE TYPE income_origin AS ENUM ('MANUAL','DERIVED');

CREATE TYPE schedule_frequency AS ENUM (
  'MONTHLY','QUARTERLY','HALF_YEARLY','ANNUAL','ON_MATURITY'
);

CREATE TYPE payment_status AS ENUM ('SCHEDULED','POSTED','CANCELLED','SUPERSEDED');

CREATE TYPE physical_asset_kind AS ENUM (
  'VEHICLE','PROPERTY','JEWELLERY','ELECTRONICS','OTHER'
);

CREATE TYPE valuation_method AS ENUM ('IDV_SLAB','QUOTE','MODEL','MANUAL');

CREATE TYPE policy_kind AS ENUM (
  'TERM_LIFE','ENDOWMENT','ULIP','HEALTH','ACCIDENT','MOTOR','HOME'
);

CREATE TYPE nominee_state AS ENUM ('SET','STALE','NONE','NOT_APPLICABLE');

CREATE TYPE obligation_kind AS ENUM (
  'INSURANCE','PUC','RC_RENEWAL','ROAD_TAX','SERVICE','WARRANTY','ADVANCE_TAX'
);

-- ---------------------------------------------------------------------
-- ISIN validation — ISO 6166. Two-letter country code, nine-character
-- NSIN, one check digit computed Luhn-style after expanding letters
-- (A=10 … Z=35). Enforced in the database so an invalid ISIN can never
-- be written by any client, importer or migration.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION isin_is_valid(code text)
RETURNS boolean
LANGUAGE plpgsql IMMUTABLE STRICT
AS $$
DECLARE
  s    text := upper(btrim(code));
  body text := '';
  ch   char;
  i    int;
  d    int;
  tot  int := 0;
  pos  int := 0;
BEGIN
  IF s !~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$' THEN
    RETURN false;
  END IF;

  FOR i IN 1..11 LOOP
    ch := substr(s, i, 1);
    IF ch ~ '^[A-Z]$' THEN
      body := body || (ascii(ch) - 55)::text;   -- A=10 … Z=35
    ELSE
      body := body || ch;
    END IF;
  END LOOP;

  FOR i IN REVERSE length(body)..1 LOOP
    d := substr(body, i, 1)::int;
    IF pos % 2 = 0 THEN d := d * 2; END IF;
    IF d > 9 THEN d := d - 9; END IF;
    tot := tot + d;
    pos := pos + 1;
  END LOOP;

  RETURN ((10 - tot % 10) % 10) = substr(s, 12, 1)::int;
END;
$$;

COMMENT ON FUNCTION isin_is_valid(text) IS
  'ISO 6166 check-digit validation. Case-insensitive by design; the column CHECK '
  'additionally requires the STORED value to be canonical uppercase, so two rows '
  'can never hold the same ISIN in different cases and defeat the unique index.';

-- Canonical form: uppercase AND check-digit valid. This pair is what the
-- instruments.isin CHECK uses.
CREATE OR REPLACE FUNCTION isin_is_canonical(code text)
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT code = upper(code) AND isin_is_valid(code); $$;

-- ---------------------------------------------------------------------
-- Indian financial year, Apr–Mar. IMMUTABLE so it can back a generated
-- column and an index.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION indian_fy(d date)
RETURNS text
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$
  SELECT CASE
    WHEN EXTRACT(MONTH FROM d) >= 4
      THEN to_char(d, 'YYYY') || '-' || to_char(d + INTERVAL '1 year', 'YY')
    ELSE to_char(d - INTERVAL '1 year', 'YYYY') || '-' || to_char(d, 'YY')
  END;
$$;

CREATE OR REPLACE FUNCTION fy_start(fy text)
RETURNS date LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT make_date(split_part(fy,'-',1)::int, 4, 1); $$;

CREATE OR REPLACE FUNCTION fy_end(fy text)
RETURNS date LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT make_date(split_part(fy,'-',1)::int + 1, 3, 31); $$;

-- Schedule FA reports foreign assets as at 31 December — a CALENDAR year,
-- while everything else here is Apr–Mar. Give it its own function so the
-- two clocks can never be silently interchanged.
CREATE OR REPLACE FUNCTION schedule_fa_year(d date)
RETURNS int LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT EXTRACT(YEAR FROM d)::int; $$;

-- ---------------------------------------------------------------------
-- Column encryption. The key lives in the application's environment and
-- is pushed into the session as a GUC — never stored in the database, so
-- a stolen dump is not a payslip.
--   SET LOCAL app.enc_key = '<hex>';
-- ---------------------------------------------------------------------

-- Named sm_* because bare `dec` collides with the SQL DECIMAL keyword and
-- fails to parse. Verified against PostgreSQL 16.
CREATE OR REPLACE FUNCTION sm_encrypt(plain text)
RETURNS bytea LANGUAGE sql STRICT
AS $$ SELECT pgp_sym_encrypt(plain, current_setting('app.enc_key')); $$;

CREATE OR REPLACE FUNCTION sm_decrypt(cipher bytea)
RETURNS text LANGUAGE sql STRICT
AS $$ SELECT pgp_sym_decrypt(cipher, current_setting('app.enc_key')); $$;

-- ---------------------------------------------------------------------
-- Reference: currencies
-- ---------------------------------------------------------------------

CREATE TABLE currencies (
  code        ccy PRIMARY KEY,
  name        text NOT NULL,
  symbol      text NOT NULL,
  minor_unit  smallint NOT NULL DEFAULT 2 CHECK (minor_unit BETWEEN 0 AND 18)
);

INSERT INTO currencies (code, name, symbol, minor_unit) VALUES
  ('INR','Indian Rupee','₹',2),
  ('USD','US Dollar','$',2),
  ('AED','UAE Dirham','dh',2);

-- ---------------------------------------------------------------------
-- Users. Single-user today, but RLS is wired from day one: a bug in one
-- query should not be able to cross a user boundary that may exist later.
-- ---------------------------------------------------------------------

CREATE TABLE users (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email          citext NOT NULL UNIQUE,
  password_hash  text NOT NULL,
  totp_secret_ct bytea,
  base_currency  ccy NOT NULL REFERENCES currencies(code) DEFAULT 'INR',
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END; $$;

CREATE TRIGGER users_touch BEFORE UPDATE ON users
  FOR EACH ROW EXECUTE FUNCTION touch_updated_at();
