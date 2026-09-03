-- Reverse of 004_prices_series.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS price_snapshots CASCADE;
DROP TABLE IF EXISTS price_snapshots_2026_09 CASCADE;
DROP TABLE IF EXISTS price_snapshots_2026_10 CASCADE;
DROP TABLE IF EXISTS price_snapshots_default CASCADE;
DROP TABLE IF EXISTS latest_prices CASCADE;
DROP TABLE IF EXISTS fx_rates CASCADE;
DROP TABLE IF EXISTS account_snapshots CASCADE;
DROP TABLE IF EXISTS networth_snapshots CASCADE;
DROP TABLE IF EXISTS networth_snapshot_lines CASCADE;
DROP TABLE IF EXISTS target_allocations CASCADE;
DROP TABLE IF EXISTS interest_rates CASCADE;
DROP TABLE IF EXISTS provider_health CASCADE;
DROP FUNCTION IF EXISTS upsert_latest_price() CASCADE;
DROP FUNCTION IF EXISTS fx_rate_at(ccy, ccy, date) CASCADE;
DROP FUNCTION IF EXISTS fx_convert(money_amt, ccy, ccy, date) CASCADE;
DROP FUNCTION IF EXISTS guard_snapshot_amendment() CASCADE;
DROP FUNCTION IF EXISTS check_targets_sum_100() CASCADE;
