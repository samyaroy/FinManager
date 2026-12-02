-- =====================================================================
-- Super Money — 010 · FX health under its real name
--
-- The FX rates come from Frankfurter, which republishes the ECB reference
-- rates, but provider_health recorded them as 'RBI'. The revision adds the
-- 'ECB' enum value in its own autocommit step first (ALTER TYPE … ADD VALUE
-- cannot be used in the transaction that adds it); this file then moves
-- the existing health row across. 'RBI' stays free for a genuine RBI
-- reference-rate source.
-- =====================================================================

INSERT INTO provider_health (
  provider, last_success_at, last_failure_at, consecutive_failures, last_error
)
SELECT 'ECB', last_success_at, last_failure_at, consecutive_failures, last_error
  FROM provider_health
 WHERE provider = 'RBI'
ON CONFLICT (provider) DO NOTHING;

DELETE FROM provider_health WHERE provider = 'RBI';
