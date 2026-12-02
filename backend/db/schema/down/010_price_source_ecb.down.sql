-- Reverse of 010_price_source_ecb.sql.
--
-- PostgreSQL cannot remove a value from an enum, so 'ECB' stays in
-- price_source after a downgrade; nothing references it once the health row
-- is moved back. Downgrading 001 drops the type itself.
INSERT INTO provider_health (
  provider, last_success_at, last_failure_at, consecutive_failures, last_error
)
SELECT 'RBI', last_success_at, last_failure_at, consecutive_failures, last_error
  FROM provider_health
 WHERE provider = 'ECB'
ON CONFLICT (provider) DO NOTHING;

DELETE FROM provider_health WHERE provider = 'ECB';
