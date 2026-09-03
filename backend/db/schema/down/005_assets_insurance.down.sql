-- Reverse of 005_assets_insurance.sql. CASCADE handles dependency order.
DROP TABLE IF EXISTS physical_assets CASCADE;
DROP TABLE IF EXISTS vehicle_details CASCADE;
DROP TABLE IF EXISTS idv_depreciation_slab CASCADE;
DROP TABLE IF EXISTS asset_valuations CASCADE;
DROP TABLE IF EXISTS policies CASCADE;
DROP TABLE IF EXISTS policy_valuations CASCADE;
DROP TABLE IF EXISTS claims CASCADE;
DROP TABLE IF EXISTS obligations CASCADE;
DROP FUNCTION IF EXISTS check_policy_has_surrender_value() CASCADE;
