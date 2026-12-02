-- =====================================================================
-- Super Money — 008 · Price partitions that never run out, and a run log
--
-- 004 created monthly price_snapshots partitions for 2026-09 and 2026-10
-- and nothing after them, so every later tick fell into the DEFAULT
-- partition, which is meant to stay empty. This adds the function that
-- creates missing months (moving any rows DEFAULT already holds for them),
-- runs it once now, and adds ingest_runs, where every scheduled fetch
-- records what it did and what it could not find.
-- =====================================================================

-- ---------------------------------------------------------------------
-- ingest_runs — one row per scheduled or manual ingestion run.
--
-- Market data only, so no RLS: like the price tables, nothing in it
-- belongs to a user. A row is written when the run starts (status NULL)
-- and completed when it ends, so a run that crashed mid-way is visible
-- as one that never finished rather than as nothing at all.
-- ---------------------------------------------------------------------

CREATE TYPE ingest_status AS ENUM ('OK','PARTIAL','FAILED');

CREATE TABLE ingest_runs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job             text NOT NULL,
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  status          ingest_status,
  target_dates    daterange,
  rows_upserted   integer NOT NULL DEFAULT 0,
  symbols_missing text[] NOT NULL DEFAULT '{}',
  warnings        text[] NOT NULL DEFAULT '{}',
  error           text,

  CONSTRAINT ingest_job_shape CHECK (job ~ '^[a-z][a-z0-9-]*$'),
  CONSTRAINT ingest_rows_nonneg CHECK (rows_upserted >= 0),
  -- A finished run says how it finished; an unfinished one does not.
  CONSTRAINT ingest_status_iff_finished CHECK ((finished_at IS NULL) = (status IS NULL)),
  CONSTRAINT ingest_finished_after_start CHECK (finished_at IS NULL OR finished_at >= started_at),
  -- A failure without a reason is a failure nobody can act on.
  CONSTRAINT ingest_failed_has_error CHECK (status IS DISTINCT FROM 'FAILED' OR error IS NOT NULL)
);

CREATE INDEX ingest_runs_job_idx ON ingest_runs (job, started_at DESC);

COMMENT ON TABLE ingest_runs IS
  'Run log for price, FX and snapshot jobs. Catch-up and the health view read '
  'it; a symbol a provider did not return is listed in symbols_missing rather '
  'than skipped silently.';

-- ---------------------------------------------------------------------
-- The monthly partitions that exist, with their bounds as timestamps.
--
-- Bounds are read back from the catalogue rather than assumed, because a
-- bound written as '2026-10-01' is interpreted in the session timezone of
-- whoever created it: UTC in Docker and CI, possibly IST on a laptop. A
-- new month must start exactly where its neighbour ends, or a sliver of
-- hours keeps leaking into DEFAULT.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION price_snapshot_partitions()
RETURNS TABLE (partition_name text, lower_bound timestamptz, upper_bound timestamptz)
LANGUAGE sql STABLE AS $$
  SELECT c.relname::text,
         substring(pg_get_expr(c.relpartbound, c.oid) FROM $re$FROM \('([^']+)'\)$re$)::timestamptz,
         substring(pg_get_expr(c.relpartbound, c.oid) FROM $re$TO \('([^']+)'\)$re$)::timestamptz
    FROM pg_inherits inh
    JOIN pg_class c ON c.oid = inh.inhrelid
   WHERE inh.inhparent = 'price_snapshots'::regclass
     AND pg_get_expr(c.relpartbound, c.oid) <> 'DEFAULT';
$$;

-- ---------------------------------------------------------------------
-- Create every missing month in [p_from, p_through].
--
-- PostgreSQL refuses CREATE TABLE … PARTITION OF for a range while the
-- DEFAULT partition holds rows in that range. So, in the caller's single
-- transaction: detach DEFAULT, create each missing month, move that
-- month's rows out of the detached DEFAULT into it, reattach DEFAULT.
-- Concurrent tick inserts wait on the locks rather than failing.
--
-- With no arguments it covers from the earliest month DEFAULT holds rows
-- for (or the current month) through two months past the current one: what
-- the monthly job and startup call. A row dated further ahead stays in
-- DEFAULT, where maintain-partitions reports it: a timestamp that far out is
-- likelier a provider's unit error than a tick, and must not create a
-- partition for every month up to it. Name the month to move such a row.
-- Returns the number of partitions created.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ensure_price_snapshot_partitions(
  p_from date DEFAULT NULL,
  p_through date DEFAULT NULL
) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  v_from    date;
  v_through date;
  m         date;
  mid       timestamptz;
  lo        timestamptz;
  hi        timestamptz;
  part      text;
  missing   date[] := '{}';
  created   integer := 0;
BEGIN
  v_from := date_trunc('month', COALESCE(
              p_from,
              LEAST((SELECT min(ts) FROM price_snapshots_default)::date, CURRENT_DATE)
            ))::date;
  v_through := date_trunc('month', COALESCE(p_through, CURRENT_DATE + interval '2 months'))::date;

  -- A month is covered when some partition contains its middle; checking
  -- the middle rather than the 1st tolerates a neighbour cut a few hours
  -- off UTC midnight.
  m := v_from;
  WHILE m <= v_through LOOP
    IF NOT EXISTS (
      SELECT 1 FROM price_snapshot_partitions() p
       WHERE p.lower_bound <= ((m + 14)::timestamp AT TIME ZONE 'UTC')
         AND p.upper_bound >  ((m + 14)::timestamp AT TIME ZONE 'UTC')
    ) THEN
      missing := missing || m;
    END IF;
    m := (m + interval '1 month')::date;
  END LOOP;

  IF cardinality(missing) = 0 THEN
    RETURN 0;
  END IF;

  -- Two callers racing would both try to create the same month.
  PERFORM pg_advisory_xact_lock(hashtext('ensure_price_snapshot_partitions'));

  ALTER TABLE price_snapshots DETACH PARTITION price_snapshots_default;

  FOREACH m IN ARRAY missing LOOP
    mid := (m + 14)::timestamp AT TIME ZONE 'UTC';
    -- Re-check under the lock: a concurrent caller may have made it.
    CONTINUE WHEN EXISTS (
      SELECT 1 FROM price_snapshot_partitions() p
       WHERE p.lower_bound <= mid AND p.upper_bound > mid
    );

    -- Abut the neighbours exactly when they sit within two days of the
    -- UTC month boundary; otherwise use the UTC boundary itself.
    lo := COALESCE(
      (SELECT max(p.upper_bound) FROM price_snapshot_partitions() p
        WHERE p.upper_bound <= mid
          AND p.upper_bound >= ((m - 2)::timestamp AT TIME ZONE 'UTC')),
      (m::timestamp AT TIME ZONE 'UTC'));
    hi := COALESCE(
      (SELECT min(p.lower_bound) FROM price_snapshot_partitions() p
        WHERE p.lower_bound >= mid
          AND p.lower_bound <= (((m + interval '1 month')::date + 2)::timestamp AT TIME ZONE 'UTC')),
      ((m + interval '1 month')::date::timestamp AT TIME ZONE 'UTC'));

    part := 'price_snapshots_' || to_char(m, 'YYYY_MM');
    EXECUTE format(
      'CREATE TABLE %I PARTITION OF price_snapshots FOR VALUES FROM (%L) TO (%L)',
      part, lo, hi);
    EXECUTE format(
      'INSERT INTO %I SELECT * FROM price_snapshots_default WHERE ts >= %L AND ts < %L',
      part, lo, hi);
    DELETE FROM price_snapshots_default WHERE ts >= lo AND ts < hi;
    created := created + 1;
  END LOOP;

  ALTER TABLE price_snapshots ATTACH PARTITION price_snapshots_default DEFAULT;
  RETURN created;
END $$;

COMMENT ON FUNCTION ensure_price_snapshot_partitions(date, date) IS
  'Creates missing monthly price_snapshots partitions, moving rows DEFAULT '
  'already holds for those months. Called by migration 0008, the monthly '
  'maintain-partitions job and on startup. DEFAULT should stay empty.';

-- Run it now: moves November/December ticks out of DEFAULT and creates
-- the months ahead.
SELECT ensure_price_snapshot_partitions();
