-- Reverse of 008_price_partitions.sql.
--
-- The monthly partitions 008 created are deliberately kept: dropping them
-- would delete the ticks they hold, and 004's schema works unchanged with
-- extra partitions attached. Downgrading 004 itself drops them with the
-- parent table.
DROP FUNCTION IF EXISTS ensure_price_snapshot_partitions(date, date) CASCADE;
DROP FUNCTION IF EXISTS price_snapshot_partitions() CASCADE;
DROP TABLE IF EXISTS ingest_runs CASCADE;
DROP TYPE IF EXISTS ingest_status CASCADE;
