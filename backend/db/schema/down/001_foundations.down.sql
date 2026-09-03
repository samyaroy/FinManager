-- Reverse of 001_foundations.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS currencies CASCADE;
DROP TABLE IF EXISTS users CASCADE;
DROP FUNCTION IF EXISTS isin_is_valid(text) CASCADE;
DROP FUNCTION IF EXISTS isin_is_canonical(text) CASCADE;
DROP FUNCTION IF EXISTS indian_fy(date) CASCADE;
DROP FUNCTION IF EXISTS fy_start(text) CASCADE;
DROP FUNCTION IF EXISTS fy_end(text) CASCADE;
DROP FUNCTION IF EXISTS schedule_fa_year(date) CASCADE;
DROP FUNCTION IF EXISTS sm_encrypt(text) CASCADE;
DROP FUNCTION IF EXISTS sm_decrypt(bytea) CASCADE;
DROP FUNCTION IF EXISTS touch_updated_at() CASCADE;
DROP TYPE IF EXISTS instrument_kind CASCADE;
DROP TYPE IF EXISTS legal_form CASCADE;
DROP TYPE IF EXISTS asset_class CASCADE;
DROP TYPE IF EXISTS account_kind CASCADE;
DROP TYPE IF EXISTS platform_kind CASCADE;
DROP TYPE IF EXISTS depository CASCADE;
DROP TYPE IF EXISTS account_status CASCADE;
DROP TYPE IF EXISTS purpose_type CASCADE;
DROP TYPE IF EXISTS holder_type CASCADE;
DROP TYPE IF EXISTS txn_type CASCADE;
DROP TYPE IF EXISTS price_source CASCADE;
DROP TYPE IF EXISTS freshness CASCADE;
DROP TYPE IF EXISTS income_kind CASCADE;
DROP TYPE IF EXISTS income_origin CASCADE;
DROP TYPE IF EXISTS schedule_frequency CASCADE;
DROP TYPE IF EXISTS payment_status CASCADE;
DROP TYPE IF EXISTS physical_asset_kind CASCADE;
DROP TYPE IF EXISTS valuation_method CASCADE;
DROP TYPE IF EXISTS policy_kind CASCADE;
DROP TYPE IF EXISTS nominee_state CASCADE;
DROP TYPE IF EXISTS obligation_kind CASCADE;
DROP DOMAIN IF EXISTS money_amt CASCADE;
DROP DOMAIN IF EXISTS qty CASCADE;
DROP DOMAIN IF EXISTS pct CASCADE;
DROP DOMAIN IF EXISTS rate_pct CASCADE;
DROP DOMAIN IF EXISTS ccy CASCADE;
DROP DOMAIN IF EXISTS last4 CASCADE;

-- 001 created these, so the reversal removes them. No CASCADE: if anything
-- outside this schema still depends on them, the downgrade should fail
-- loudly rather than quietly breaking it.
DROP EXTENSION IF EXISTS citext;
DROP EXTENSION IF EXISTS btree_gist;
DROP EXTENSION IF EXISTS pgcrypto;
