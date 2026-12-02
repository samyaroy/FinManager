-- Reverse of 011_history_valuation.sql.
DROP FUNCTION IF EXISTS holding_value_daily(uuid, date, date) CASCADE;
DROP FUNCTION IF EXISTS position_qty_at(uuid, uuid, date) CASCADE;
DROP FUNCTION IF EXISTS instrument_category(instrument_kind, char) CASCADE;
