-- Reverse of 002_instruments_accounts.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS instruments CASCADE;
DROP TABLE IF EXISTS instrument_identifiers CASCADE;
DROP TABLE IF EXISTS institutions CASCADE;
DROP TABLE IF EXISTS accounts CASCADE;
DROP FUNCTION IF EXISTS check_bo_id_shape() CASCADE;
