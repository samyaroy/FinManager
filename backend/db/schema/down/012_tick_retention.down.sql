-- Removes the retention functions. Partitions already dropped stay dropped:
-- their ticks were redundant with price_daily, which is why they could go.
DROP FUNCTION IF EXISTS drop_old_price_snapshot_partitions(integer);
DROP FUNCTION IF EXISTS price_snapshot_retention(integer);
