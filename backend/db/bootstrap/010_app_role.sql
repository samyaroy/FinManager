-- Local runtime role. Migrations run as the owning `supermoney` role; the API
-- must not, because PostgreSQL superusers bypass row-level security.
DO $bootstrap$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supermoney_app') THEN
    CREATE ROLE supermoney_app LOGIN PASSWORD 'localapp';
  END IF;
END
$bootstrap$;

GRANT CONNECT ON DATABASE supermoney TO supermoney_app;
GRANT USAGE ON SCHEMA public TO supermoney_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO supermoney_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO supermoney_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO supermoney_app;

ALTER DEFAULT PRIVILEGES FOR ROLE supermoney IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO supermoney_app;
ALTER DEFAULT PRIVILEGES FOR ROLE supermoney IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO supermoney_app;
ALTER DEFAULT PRIVILEGES FOR ROLE supermoney IN SCHEMA public
  GRANT EXECUTE ON FUNCTIONS TO supermoney_app;
