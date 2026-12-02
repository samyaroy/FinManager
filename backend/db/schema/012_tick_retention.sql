-- =====================================================================
-- Super Money — 012 · Tick retention
--
-- price_snapshots holds every intraday tick. Once a month's canonical
-- closes are in price_daily, its ticks are redundant, so partitions older
-- than the retention window (60 days by default) are dropped, but only
-- partitions whose every tick is covered. Nothing here runs at migration
-- time: the monthly tick-retention job calls drop_old_price_snapshot_partitions.
-- =====================================================================

-- ---------------------------------------------------------------------
-- What could be dropped, and why not.
--
-- A partition is droppable when its upper bound is older than the window
-- and:
--   1. it holds no MANUAL tick: a price typed in by hand (Dubai, say)
--      exists nowhere else;
--   2. every provider tick is covered: price_daily has a close for that
--      instrument within a day of the tick's UTC date. The day either side
--      allows for the crypto close (00:00 UTC on the next date) and for a
--      provider repeating the last trade's time on a holiday.
-- Anything else is kept, with the reason, for the job to report.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION price_snapshot_retention(p_keep_days integer DEFAULT 60)
RETURNS TABLE (
  partition_name text, lower_bound timestamptz, upper_bound timestamptz,
  droppable boolean, reason text
) LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_column
DECLARE
  p         record;
  manual    boolean;
  uncovered text[];
BEGIN
  IF p_keep_days IS NULL OR p_keep_days < 7 THEN
    RAISE EXCEPTION 'keep at least 7 days of ticks, not %', p_keep_days
      USING ERRCODE = 'invalid_parameter_value';
  END IF;

  FOR p IN
    SELECT x.partition_name, x.lower_bound, x.upper_bound
      FROM price_snapshot_partitions() x
     WHERE x.upper_bound <= now() - make_interval(days => p_keep_days)
     ORDER BY x.lower_bound
  LOOP
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %I WHERE source = ''MANUAL'')',
                   p.partition_name)
       INTO manual;
    EXECUTE format($q$
      SELECT array_agg(DISTINCT i.uid ORDER BY i.uid)
        FROM (SELECT DISTINCT instrument_id, (ts AT TIME ZONE 'UTC')::date AS d
                FROM %I WHERE source <> 'MANUAL') s
        JOIN instruments i ON i.id = s.instrument_id
       WHERE NOT EXISTS (
         SELECT 1 FROM price_daily pd
          WHERE pd.instrument_id = s.instrument_id
            AND pd.trade_date BETWEEN s.d - 1 AND s.d + 1)
    $q$, p.partition_name)
       INTO uncovered;

    partition_name := p.partition_name;
    lower_bound    := p.lower_bound;
    upper_bound    := p.upper_bound;
    IF manual THEN
      droppable := false;
      reason    := 'holds hand-entered prices, which exist nowhere else';
    ELSIF uncovered IS NOT NULL THEN
      droppable := false;
      reason    := 'price_daily has no close near some ticks of '
                   || array_to_string(uncovered[1:5], ', ')
                   || CASE WHEN cardinality(uncovered) > 5
                           THEN format(' and %s more', cardinality(uncovered) - 5)
                           ELSE '' END;
    ELSE
      droppable := true;
      reason    := NULL;
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;

COMMENT ON FUNCTION price_snapshot_retention(integer) IS
  'Lists price_snapshots partitions older than the window, whether each may '
  'be dropped, and why not. Read-only.';

-- Drops what price_snapshot_retention allows, under the same advisory lock
-- as ensure_price_snapshot_partitions so the two never race. Returns one
-- row per old partition: dropped, or kept with its reason.
CREATE OR REPLACE FUNCTION drop_old_price_snapshot_partitions(p_keep_days integer DEFAULT 60)
RETURNS TABLE (partition_name text, dropped boolean, reason text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
  r record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ensure_price_snapshot_partitions'));
  FOR r IN SELECT * FROM price_snapshot_retention(p_keep_days) LOOP
    partition_name := r.partition_name;
    IF r.droppable THEN
      EXECUTE format('DROP TABLE %I', r.partition_name);
      dropped := true;
      reason  := NULL;
    ELSE
      dropped := false;
      reason  := r.reason;
    END IF;
    RETURN NEXT;
  END LOOP;
END $$;

COMMENT ON FUNCTION drop_old_price_snapshot_partitions(integer) IS
  'Drops price_snapshots partitions older than the window whose ticks '
  'price_daily fully covers; keeps the rest and says why. Called monthly '
  'by the tick-retention job.';
