-- Reverse of 007_goals_audit_views.sql. CASCADE handles dependency order.
DROP VIEW IF EXISTS v_positions_by_instrument CASCADE;
DROP VIEW IF EXISTS v_positions_by_account CASCADE;
DROP VIEW IF EXISTS v_split_positions CASCADE;
DROP VIEW IF EXISTS v_account_latest_balance CASCADE;
DROP VIEW IF EXISTS v_account_attention CASCADE;
DROP VIEW IF EXISTS v_calendar CASCADE;
DROP VIEW IF EXISTS v_allocation_drift CASCADE;
DROP TABLE IF EXISTS goals CASCADE;
DROP TABLE IF EXISTS goal_links CASCADE;
DROP TABLE IF EXISTS import_batches CASCADE;
DROP TABLE IF EXISTS audit_log CASCADE;
DROP FUNCTION IF EXISTS check_goal_weights() CASCADE;
DROP FUNCTION IF EXISTS audit_row() CASCADE;
DROP FUNCTION IF EXISTS current_app_user() CASCADE;
