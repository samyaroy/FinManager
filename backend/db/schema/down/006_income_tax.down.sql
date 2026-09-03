-- Reverse of 006_income_tax.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS income_sources CASCADE;
DROP TABLE IF EXISTS income_schedules CASCADE;
DROP TABLE IF EXISTS schedule_payments CASCADE;
DROP TABLE IF EXISTS income_entries CASCADE;
DROP TABLE IF EXISTS tds_credits CASCADE;
DROP TABLE IF EXISTS tax_parameters CASCADE;
DROP TABLE IF EXISTS advance_tax_schedule CASCADE;
DROP TABLE IF EXISTS advance_tax_payments CASCADE;
DROP TABLE IF EXISTS foreign_asset_snapshots CASCADE;
DROP TABLE IF EXISTS tax_documents CASCADE;
