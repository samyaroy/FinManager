-- =====================================================================
-- Super Money — 910 · Price history constraint tests
--
-- price_daily, its amendment guard, ingest_runs, and the price_snapshots
-- partition maintenance. Run after 900_constraints.sql on the same
-- database: it reuses must_fail / must_pass and appends to _t.
-- Synthetic instruments only.
-- =====================================================================

\set ON_ERROR_STOP on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION must_hold(n int, label text, ok boolean, detail text DEFAULT NULL)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO _t VALUES (n, label, 'holds',
                         CASE WHEN ok THEN 'holds' ELSE 'DOES NOT HOLD ' || coalesce(detail, '') END,
                         coalesce(ok, false));
$$;

DELETE FROM _t WHERE n BETWEEN 200 AND 299;

INSERT INTO instruments (id, uid, kind, legal_form, name, currency, exchange) VALUES
  ('99999999-0000-0000-0000-000000000001','INTERNAL:SYN-PD','EQUITY','NONE','Synthetic price-daily','INR','NSE');

INSERT INTO price_daily (instrument_id, trade_date, close, currency, source, staleness) VALUES
  ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 30, 100.00, 'INR', 'YFINANCE', 'EOD'),
  ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 2,  101.00, 'INR', 'YFINANCE', 'EOD');

\o /dev/null
-- =====================================================================
-- PRICE_DAILY: one canonical close per instrument per trade date
-- =====================================================================
SELECT must_fail(201, 'a close of zero',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 3, 0, 'INR','YFINANCE','EOD')$q$,
  '23514');

SELECT must_fail(202, 'a negative adjusted close',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,adj_close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 3, 10, -1, 'INR','YFINANCE','EOD')$q$,
  '23514');

SELECT must_fail(203, 'a close dated after tomorrow',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE + 2, 10, 'INR','YFINANCE','EOD')$q$,
  '23514');

SELECT must_fail(204, 'a LIVE tick stored as a daily close',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 3, 10, 'INR','YFINANCE','LIVE')$q$,
  '23514');

SELECT must_fail(205, 'a DERIVED source passed off as EOD',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 3, 10, 'INR','DERIVED','EOD')$q$,
  '23514');

SELECT must_fail(206, 'a provider close labelled DERIVED',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 3, 10, 'INR','YFINANCE','DERIVED')$q$,
  '23514');

SELECT must_fail(207, 'a second close for the same trade date',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 2, 99, 'INR','AMFI','EOD')$q$,
  '23505');

SELECT must_pass(208, 'backfill inserts a close from years ago',
  $q$INSERT INTO price_daily (instrument_id,trade_date,close,currency,source,staleness)
     VALUES ('99999999-0000-0000-0000-000000000001', CURRENT_DATE - 1500, 55.5, 'INR','YFINANCE','EOD')$q$);

-- ---------------------------------------------------------------------
-- The amendment guard: a close older than 7 days is history
-- ---------------------------------------------------------------------
SELECT must_fail(209, 'rewriting a close older than 7 days',
  $q$UPDATE price_daily SET close = 90 WHERE trade_date = CURRENT_DATE - 30$q$,
  '23001');

SELECT must_fail(210, 'deleting a close older than 7 days',
  $q$DELETE FROM price_daily WHERE trade_date = CURRENT_DATE - 30$q$,
  '23001');

SELECT must_pass(211, 'correcting a close from this week',
  $q$UPDATE price_daily SET close = 101.50 WHERE trade_date = CURRENT_DATE - 2$q$);

SET app.allow_backdated_amend = 'on';
SELECT must_pass(212, 'rewriting an old close with allow_backdated_amend',
  $q$UPDATE price_daily SET close = 99.75 WHERE trade_date = CURRENT_DATE - 30$q$);
SELECT must_pass(213, 'deleting an old close with allow_backdated_amend',
  $q$DELETE FROM price_daily WHERE trade_date = CURRENT_DATE - 1500$q$);
RESET app.allow_backdated_amend;

SELECT must_hold(214, 'the amended close was written',
  (SELECT close = 99.75 FROM price_daily WHERE trade_date = CURRENT_DATE - 30));
-- A BEFORE DELETE trigger that returns NEW (NULL) silently cancels the
-- delete; this one returns OLD, so the row is really gone.
SELECT must_hold(215, 'the allowed delete really removed the row',
  NOT EXISTS (SELECT 1 FROM price_daily WHERE trade_date = CURRENT_DATE - 1500));

-- =====================================================================
-- INGEST_RUNS: a run log that cannot contradict itself
-- =====================================================================
SELECT must_fail(220, 'a job name that is not kebab-case',
  $q$INSERT INTO ingest_runs (job) VALUES ('EOD_IN')$q$, '23514');

SELECT must_fail(221, 'a finished run with no status',
  $q$INSERT INTO ingest_runs (job, finished_at) VALUES ('eod-in', now())$q$, '23514');

SELECT must_fail(222, 'a status on a run still going',
  $q$INSERT INTO ingest_runs (job, status) VALUES ('eod-in', 'OK')$q$, '23514');

SELECT must_fail(223, 'a run that finished before it started',
  $q$INSERT INTO ingest_runs (job, started_at, finished_at, status)
     VALUES ('eod-in', now(), now() - interval '1 hour', 'OK')$q$, '23514');

SELECT must_fail(224, 'a FAILED run with no error',
  $q$INSERT INTO ingest_runs (job, finished_at, status) VALUES ('eod-in', now(), 'FAILED')$q$,
  '23514');

SELECT must_fail(225, 'a negative row count',
  $q$INSERT INTO ingest_runs (job, rows_upserted) VALUES ('eod-in', -1)$q$, '23514');

SELECT must_pass(226, 'a PARTIAL run naming what was missing',
  $q$INSERT INTO ingest_runs (job, finished_at, status, target_dates, rows_upserted,
                              symbols_missing, warnings)
     VALUES ('eod-in', now(), 'PARTIAL', daterange(CURRENT_DATE - 5, CURRENT_DATE, '[]'), 12,
             ARRAY['INTERNAL:SYN-PD'], ARRAY['INTERNAL:SYN-PD: symbol not found'])$q$);

-- =====================================================================
-- PARTITIONS: months stay ahead; a stray tick is moved, not multiplied
-- =====================================================================
-- Partitions are cut on UTC month boundaries, so every check here is in UTC.
SELECT must_hold(230, 'partitions cover this month through two months ahead (UTC)',
  NOT EXISTS (
    SELECT 1 FROM generate_series(0, 2) AS k,
         LATERAL (SELECT (date_trunc('month', now() AT TIME ZONE 'UTC')
                          + make_interval(months => k)) AT TIME ZONE 'UTC' AS lo,
                         (date_trunc('month', now() AT TIME ZONE 'UTC')
                          + make_interval(months => k + 1)) AT TIME ZONE 'UTC' AS hi) m
     WHERE NOT EXISTS (SELECT 1 FROM price_snapshot_partitions() p
                        WHERE p.lower_bound <= m.lo AND p.upper_bound >= m.hi)));

INSERT INTO price_snapshots (instrument_id, ts, price, currency, source, staleness)
VALUES ('99999999-0000-0000-0000-000000000001',
        (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '9 months 3 days')
          AT TIME ZONE 'UTC',
        102, 'INR', 'YFINANCE', 'DELAYED');

SELECT must_hold(231, 'a tick nine months ahead lands in DEFAULT',
  (SELECT count(*) = 1 FROM price_snapshots_default));

-- A timestamp that far out is likelier a unit error than a tick: the
-- routine call must not create a partition for every month up to it.
SELECT must_hold(232, 'routine maintenance leaves a far-future tick in DEFAULT',
  ensure_price_snapshot_partitions() = 0
  AND (SELECT count(*) = 1 FROM price_snapshots_default));

-- Separate statements: a subquery in the same statement reads the snapshot
-- taken before the function moved anything.
SELECT must_hold(233, 'naming its month creates exactly one partition',
  ensure_price_snapshot_partitions(
    (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '9 months')::date,
    (date_trunc('month', now() AT TIME ZONE 'UTC') + interval '9 months')::date) = 1);

SELECT must_hold(234, 'and DEFAULT is empty again',
  NOT EXISTS (SELECT 1 FROM price_snapshots_default));

SELECT must_hold(235, 'the tick now lives in its own month',
  (SELECT tableoid::regclass::text = 'price_snapshots_'
          || to_char(date_trunc('month', now() AT TIME ZONE 'UTC') + interval '9 months',
                     'YYYY_MM')
     FROM price_snapshots WHERE instrument_id = '99999999-0000-0000-0000-000000000001'),
  (SELECT tableoid::regclass::text
     FROM price_snapshots WHERE instrument_id = '99999999-0000-0000-0000-000000000001'));

SELECT must_hold(236, 'running maintenance again creates nothing',
  ensure_price_snapshot_partitions() = 0);

-- =====================================================================
-- TICK RETENTION (012): old ticks go only once price_daily covers them
-- =====================================================================
-- A month long past, made for this test, with two ticks and no closes yet.
SELECT ensure_price_snapshot_partitions('2025-01-01', '2025-01-01');
INSERT INTO price_snapshots (instrument_id, ts, price, currency, source, staleness) VALUES
  ('99999999-0000-0000-0000-000000000001', '2025-01-06 10:00+00', 50, 'INR', 'YFINANCE', 'DELAYED'),
  ('99999999-0000-0000-0000-000000000001', '2025-01-07 10:00+00', 51, 'INR', 'YFINANCE', 'DELAYED');

SELECT must_fail(240, 'a retention window under a week',
  $q$SELECT * FROM price_snapshot_retention(3)$q$, '22023');

SELECT must_hold(241, 'uncovered ticks keep their partition, with the reason',
  (SELECT NOT droppable AND reason LIKE '%INTERNAL:SYN-PD%'
     FROM price_snapshot_retention() WHERE partition_name = 'price_snapshots_2025_01'));

SELECT must_hold(242, 'the drop refuses it and the ticks survive',
  (SELECT NOT dropped FROM drop_old_price_snapshot_partitions()
    WHERE partition_name = 'price_snapshots_2025_01'));
SELECT must_hold(243, '... both ticks still there',
  (SELECT count(*) = 2 FROM price_snapshots_2025_01));

SELECT must_hold(244, 'this month is never a candidate',
  NOT EXISTS (SELECT 1 FROM price_snapshot_retention()
               WHERE upper_bound > now() - interval '60 days'));

-- The 6th's close and the 8th's (a day after the 7th's tick) cover both.
INSERT INTO price_daily (instrument_id, trade_date, close, currency, source, staleness) VALUES
  ('99999999-0000-0000-0000-000000000001', '2025-01-06', 50.5, 'INR', 'YFINANCE', 'EOD'),
  ('99999999-0000-0000-0000-000000000001', '2025-01-08', 51.5, 'INR', 'YFINANCE', 'EOD');

SELECT must_hold(245, 'covered, the partition is droppable',
  (SELECT droppable FROM price_snapshot_retention()
    WHERE partition_name = 'price_snapshots_2025_01'));
SELECT must_hold(246, 'and the drop removes it',
  (SELECT dropped FROM drop_old_price_snapshot_partitions()
    WHERE partition_name = 'price_snapshots_2025_01'));
SELECT must_hold(247, '... the table is gone',
  to_regclass('price_snapshots_2025_01') IS NULL);

-- A hand-typed price is the only record of it: never dropped.
SELECT ensure_price_snapshot_partitions('2025-02-01', '2025-02-01');
INSERT INTO price_snapshots (instrument_id, ts, price, currency, source, staleness) VALUES
  ('99999999-0000-0000-0000-000000000001', '2025-02-10 10:00+00', 52, 'INR', 'MANUAL', 'MANUAL');
INSERT INTO price_daily (instrument_id, trade_date, close, currency, source, staleness) VALUES
  ('99999999-0000-0000-0000-000000000001', '2025-02-10', 52, 'INR', 'YFINANCE', 'EOD');
SELECT must_hold(248, 'a partition with a MANUAL price is kept',
  (SELECT NOT dropped AND reason LIKE 'holds hand-entered%'
     FROM drop_old_price_snapshot_partitions()
    WHERE partition_name = 'price_snapshots_2025_02'));

\o
-- =====================================================================
-- RESULTS
-- =====================================================================
\echo ''
\echo '================ PRICE HISTORY TEST RESULTS ================'
SELECT n, rpad(name, 56) AS test,
       CASE WHEN pass THEN 'PASS' ELSE '**FAIL**' END AS result,
       left(got, 46) AS detail
FROM _t WHERE n BETWEEN 200 AND 299 ORDER BY n;

\echo ''
SELECT count(*) FILTER (WHERE pass)     AS passed,
       count(*) FILTER (WHERE NOT pass) AS failed,
       count(*)                          AS total
FROM _t WHERE n BETWEEN 200 AND 299;
