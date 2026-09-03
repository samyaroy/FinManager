-- Reverse of 003_ledger.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS transactions CASCADE;
DROP TABLE IF EXISTS tax_lots CASCADE;
DROP TABLE IF EXISTS lot_disposals CASCADE;
DROP FUNCTION IF EXISTS ledger_append_only() CASCADE;
DROP FUNCTION IF EXISTS check_reversal_mirrors() CASCADE;
DROP FUNCTION IF EXISTS check_lot_not_overdrawn() CASCADE;
