-- =====================================================================
-- Super Money — 900 · Constraint tests
--
-- Every constraint that encodes a business rule gets a negative test.
-- A constraint nobody has watched fail is a comment, not a guarantee.
-- =====================================================================

\set ON_ERROR_STOP on
SET client_min_messages = warning;

SET app.enc_key = 'test-key-not-for-production';

CREATE TABLE IF NOT EXISTS _t (n int, name text, expected text, got text, pass boolean);
TRUNCATE _t;

CREATE OR REPLACE FUNCTION must_fail(n int, label text, stmt text, expect_sqlstate text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE state text; msg text;
BEGIN
  BEGIN
    -- DEFERRABLE INITIALLY DEFERRED triggers fire at COMMIT, which is
    -- outside this handler's scope. Forcing them immediate is what makes
    -- deferred constraints testable at all.
    SET CONSTRAINTS ALL IMMEDIATE;
    EXECUTE stmt;
    INSERT INTO _t VALUES (n, label, 'rejected', 'ACCEPTED — constraint missing', false);
    RETURN;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    INSERT INTO _t VALUES (
      n, label, 'rejected', state || ' ' || left(msg, 58),
      expect_sqlstate IS NULL OR state = expect_sqlstate);
  END;
END $$;

CREATE OR REPLACE FUNCTION must_pass(n int, label text, stmt text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE state text; msg text;
BEGIN
  BEGIN
    SET CONSTRAINTS ALL IMMEDIATE;
    EXECUTE stmt;
    INSERT INTO _t VALUES (n, label, 'accepted', 'accepted', true);
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    INSERT INTO _t VALUES (n, label, 'accepted', 'REJECTED ' || state || ' ' || left(msg, 50), false);
  END;
END $$;

-- ---------------------------------------------------------------------
-- Fixtures
-- ---------------------------------------------------------------------
INSERT INTO users (id, email, password_hash)
VALUES ('11111111-1111-1111-1111-111111111111', 'sam@example.com', 'argon2:x');
SET app.user_id = '11111111-1111-1111-1111-111111111111';

INSERT INTO institutions (id, name, platform_kind) VALUES
  ('22222222-0000-0000-0000-000000000001','Upstox','DEMAT_BROKER'),
  ('22222222-0000-0000-0000-000000000002','IndMoney','DEMAT_BROKER'),
  ('22222222-0000-0000-0000-000000000003','HDFC Bank','BANK'),
  ('22222222-0000-0000-0000-000000000004','India Post','POST_OFFICE');

INSERT INTO instruments (id, uid, kind, legal_form, name, isin, currency, exchange) VALUES
  ('33333333-0000-0000-0000-000000000001','ISIN:INE018A01030','EQUITY','COMPANY_SHARE','Larsen & Toubro','INE018A01030','INR','NSE'),
  ('33333333-0000-0000-0000-000000000002','ISIN:INE040A01034','EQUITY','COMPANY_SHARE','HDFC Bank','INE040A01034','INR','NSE'),
  ('33333333-0000-0000-0000-000000000003','ISIN:INF200KA1580','ETF','MF_SCHEME','SBI Nifty Bank ETF','INF200KA1580','INR','NSE'),
  ('33333333-0000-0000-0000-000000000004','CG:bitcoin','CRYPTO','VIRTUAL_DIGITAL_ASSET','Bitcoin',NULL,'INR',NULL);

INSERT INTO accounts (id, user_id, institution_id, kind, label, currency, depository, holder, opened_on)
VALUES
  ('44444444-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000001','DEMAT','Upstox demat','INR','CDSL','FIRST','2023-06-01'),
  ('44444444-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000002','DEMAT','IndMoney demat','INR','CDSL','FIRST','2024-01-15');

\o /dev/null
-- =====================================================================
-- INSTRUMENT IDENTITY
-- =====================================================================
SELECT must_fail(1, 'ISIN with a bad check digit',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INE040A01035','EQUITY','COMPANY_SHARE','Fake','INE040A01035','INR')$q$);

SELECT must_fail(2, 'ISIN stored in lowercase',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:ine018a01030','EQUITY','COMPANY_SHARE','Lower','ine018a01030','INR')$q$);

SELECT must_fail(3, 'uid that disagrees with the isin column',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INE009A01021','EQUITY','COMPANY_SHARE','Mismatch','INE154A01025','INR')$q$);

SELECT must_fail(4, 'crypto given an invented ISIN',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INE154A01025','CRYPTO','VIRTUAL_DIGITAL_ASSET','FakeCoin','INE154A01025','INR')$q$);

SELECT must_fail(5, 'INF (MF scheme) ISIN filed as a company share',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INF959L01FP2','ETF','COMPANY_SHARE','Misfiled ETF','INF959L01FP2','INR')$q$);

SELECT must_fail(6, 'two instruments claiming one ISIN',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INE018A01030','EQUITY','COMPANY_SHARE','Duplicate','INE018A01030','INR')$q$);

SELECT must_pass(7, 'valid instrument with a correct INF/MF_SCHEME pairing',
  $q$INSERT INTO instruments (uid,kind,legal_form,name,isin,currency)
     VALUES ('ISIN:INF959L01FP2','MUTUAL_FUND','MF_SCHEME','Tata Midcap Momentum','INF959L01FP2','INR')$q$);

-- =====================================================================
-- ACCOUNTS
-- =====================================================================
SELECT must_fail(10, 'account carrying BOTH a floor and a target',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency,purpose_type,balance_floor,balance_target)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000003',
             'SAVINGS','Ambiguous','INR','OPERATING',5000,500000)$q$);

SELECT must_fail(11, 'fixed deposit missing its rate and frequency',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency,principal,matures_on)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000003',
             'FIXED_DEPOSIT','Incomplete FD','INR',102000,'2027-07-06')$q$);

SELECT must_fail(12, 'demat account with no depository',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000001',
             'DEMAT','No depository','INR')$q$);

SELECT must_fail(13, 'credit card with no credit limit',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000003',
             'CREDIT_CARD','No limit','INR')$q$);

SELECT must_fail(14, 'CDSL BO ID that is not 16 digits',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency,depository,bo_id_ct)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000001',
             'DEMAT','Bad BO ID','INR','CDSL',sm_encrypt('12081800879706'))$q$);

SELECT must_pass(15, 'CDSL BO ID of exactly 16 digits',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency,depository,bo_id_ct)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000001',
             'DEMAT','Good BO ID','INR','CDSL',sm_encrypt('1208180087970662'))$q$);

SELECT must_fail(16, 'maturity date before the opening date',
  $q$INSERT INTO accounts (user_id,institution_id,kind,label,currency,opened_on,matures_on,
                           principal,interest_rate,payout_frequency)
     VALUES ('11111111-1111-1111-1111-111111111111','22222222-0000-0000-0000-000000000003',
             'FIXED_DEPOSIT','Backwards','INR','2026-01-01','2025-01-01',100000,7.05,'ON_MATURITY')$q$);

-- =====================================================================
-- LEDGER SIGN CONVENTIONS
-- =====================================================================
SELECT must_fail(20, 'SELL with a positive quantity',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','SELL',5,3890,19450,'INR','2026-08-01')$q$);

SELECT must_fail(21, 'BUY that increases cash',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','BUY',3,3640.63,10921.89,'INR','2026-08-01')$q$);

SELECT must_fail(22, 'BUY with no price',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','BUY',3,-10921.89,'INR','2026-08-01')$q$);

SELECT must_fail(23, 'DIVIDEND that moves the position quantity',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','DIVIDEND',1,340,'INR','2026-06-19')$q$);

SELECT must_fail(24, 'transaction dated in the future (mistyped year)',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','BUY',3,3640.63,-10921.89,'INR','2062-08-01')$q$);

SELECT must_fail(25, 'trade with no instrument named',
  $q$INSERT INTO transactions (user_id,account_id,txn_type,quantity,price,cash_delta,currency,trade_date)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             'BUY',3,3640.63,-10921.89,'INR','2026-08-01')$q$);

-- Real transactions: L&T split across two brokers, matching the sheet.
INSERT INTO transactions (id,user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,currency,trade_date,source_ref)
VALUES
 ('55555555-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001','33333333-0000-0000-0000-000000000001','BUY',3, 3640.63,-10921.89,'INR','2024-03-11','UPX-1'),
 ('55555555-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000002','33333333-0000-0000-0000-000000000001','BUY',10,3395.53,-33955.30,'INR','2025-09-12','IND-1');

SELECT must_fail(26, 're-importing the same broker row (duplicate source_ref)',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,price,cash_delta,currency,trade_date,source_ref)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','BUY',3,3640.63,-10921.89,'INR','2024-03-11','UPX-1')$q$);

SELECT must_fail(27, 'DELETE from the ledger',
  $q$DELETE FROM transactions WHERE id = '55555555-0000-0000-0000-000000000001'$q$,
  '23001');   -- restrict_violation, as raised by the append-only trigger

SELECT must_fail(28, 'editing a posted transaction amount',
  $q$UPDATE transactions SET quantity = 99 WHERE id = '55555555-0000-0000-0000-000000000001'$q$,
  '23001');

SELECT must_pass(29, 'annotating a posted transaction (note stays editable)',
  $q$UPDATE transactions SET note = 'first tranche' WHERE id = '55555555-0000-0000-0000-000000000001'$q$);

SELECT must_fail(30, 'a REVERSAL that does not mirror its target',
  $q$INSERT INTO transactions (user_id,account_id,instrument_id,txn_type,quantity,cash_delta,currency,trade_date,reverses_id)
     VALUES ('11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001',
             '33333333-0000-0000-0000-000000000001','REVERSAL',-2,10921.89,'INR','2026-08-02',
             '55555555-0000-0000-0000-000000000001')$q$);

-- =====================================================================
-- EFFECTIVE-DATED CONFIG
-- =====================================================================
INSERT INTO target_allocations (user_id,category,target_pct,valid) VALUES
 ('11111111-1111-1111-1111-111111111111','SAVINGS',      24.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','DEPOSITS',     44.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','BONDS',         5.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','PPF',          10.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','MUTUAL_FUNDS',  5.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','EQUITY_IN',     5.0,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','EQUITY_US',     2.5,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','EQUITY_AE',     2.5,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','CRYPTO',        0.5,'[2026-04-01,)'),
 ('11111111-1111-1111-1111-111111111111','OTHER',         1.5,'[2026-04-01,)');

SELECT must_fail(40, 'two target weights for one category at the same time',
  $q$INSERT INTO target_allocations (user_id,category,target_pct,valid)
     VALUES ('11111111-1111-1111-1111-111111111111','CRYPTO',3.0,'[2026-06-01,)')$q$,
  '23P01');

SELECT must_fail(41, 'target weights that no longer sum to 100',
  $q$INSERT INTO target_allocations (user_id,category,target_pct,valid)
     VALUES ('11111111-1111-1111-1111-111111111111','CRYPTO',9.0,'[2020-01-01,2020-06-01)')$q$);

SELECT must_pass(42, 'overlapping interest rate periods rejected, adjacent accepted',
  $q$INSERT INTO interest_rates (account_id,rate,valid)
     VALUES ('44444444-0000-0000-0000-000000000001',3.0,'[2025-01-01,2026-01-01)'),
            ('44444444-0000-0000-0000-000000000001',3.5,'[2026-01-01,)')$q$);

SELECT must_fail(43, 'an interest rate period overlapping an existing one',
  $q$INSERT INTO interest_rates (account_id,rate,valid)
     VALUES ('44444444-0000-0000-0000-000000000001',4.0,'[2025-06-01,2026-06-01)')$q$,
  '23P01');

-- =====================================================================
-- PHYSICAL ASSETS & INSURANCE
-- =====================================================================
INSERT INTO physical_assets (id,user_id,kind,name,acquired_on,acquisition_cost,currency,method)
VALUES ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
        'VEHICLE','Maruti Swift VXi','2023-03-14',742000,'INR','IDV_SLAB');

SELECT must_fail(50, 'a car marked as an investable asset',
  $q$INSERT INTO physical_assets (user_id,kind,name,acquired_on,acquisition_cost,currency,method,is_investable)
     VALUES ('11111111-1111-1111-1111-111111111111','VEHICLE','Sneaky car','2023-03-14',742000,'INR','IDV_SLAB',true)$q$);

SELECT must_fail(51, 'RC validity longer than the 15-year term',
  $q$INSERT INTO vehicle_details (asset_id,registration_no,make,model,manufacture_year,
                                  ex_showroom_price,first_registered,rc_valid_till)
     VALUES ('66666666-0000-0000-0000-000000000001','WB15AB4821','Maruti','Swift',2023,
             742000,'2023-03-14','2045-03-14')$q$);

SELECT must_pass(52, 'RC validity of exactly 15 years',
  $q$INSERT INTO vehicle_details (asset_id,registration_no,make,model,manufacture_year,
                                  ex_showroom_price,first_registered,rc_valid_till)
     VALUES ('66666666-0000-0000-0000-000000000001','WB15AB4821','Maruti','Swift',2023,
             742000,'2023-03-14','2038-03-14')$q$);

INSERT INTO policies (id,user_id,kind,insurer,name,sum_assured,premium,premium_frequency,currency,start_date,deduction_section)
VALUES ('77777777-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
        'TERM_LIFE','HDFC Life','Click 2 Protect',10000000,12400,'ANNUAL','INR','2021-01-18','80C');

SELECT must_fail(60, 'a term life policy given a surrender value',
  $q$INSERT INTO policy_valuations (policy_id,as_of,surrender_value,currency)
     VALUES ('77777777-0000-0000-0000-000000000001','2026-03-31',78400,'INR')$q$);

SELECT must_fail(61, 'a motor policy not linked to a vehicle',
  $q$INSERT INTO policies (user_id,kind,insurer,name,sum_assured,premium,premium_frequency,currency,start_date)
     VALUES ('11111111-1111-1111-1111-111111111111','MOTOR','ICICI Lombard','Swift cover',
             445200,18400,'ANNUAL','INR','2026-03-14')$q$);

SELECT must_fail(62, 'employer-provided cover claiming a premium and a deduction',
  $q$INSERT INTO policies (user_id,kind,insurer,name,sum_assured,premium,premium_frequency,
                           currency,start_date,is_employer_provided,deduction_section)
     VALUES ('11111111-1111-1111-1111-111111111111','HEALTH','Employer','Group cover',
             500000,18600,'ANNUAL','INR','2026-04-01',true,'80D')$q$);

SELECT must_fail(63, 'a health policy claiming the 80C section',
  $q$INSERT INTO policies (user_id,kind,insurer,name,sum_assured,premium,premium_frequency,
                           currency,start_date,deduction_section)
     VALUES ('11111111-1111-1111-1111-111111111111','HEALTH','Star Health','Optima',
             1000000,18600,'ANNUAL','INR','2026-12-04','80C')$q$);

-- =====================================================================
-- INCOME — the duplicate-coupon guard
-- =====================================================================
INSERT INTO accounts (id,user_id,institution_id,kind,label,currency,opened_on,matures_on,
                      principal,interest_rate,payout_frequency)
VALUES ('44444444-0000-0000-0000-000000000009','11111111-1111-1111-1111-111111111111',
        '22222222-0000-0000-0000-000000000004','POST_OFFICE_MIS','Postal MIS 1743','INR',
        '2022-11-04','2027-11-04',450000,7.4,'MONTHLY');

INSERT INTO income_schedules (id,user_id,account_id,label,basis_amount,rate,frequency,currency,first_due_on,last_due_on)
VALUES ('88888888-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111',
        '44444444-0000-0000-0000-000000000009','Post Office MIS',450000,7.4,'MONTHLY','INR',
        '2022-12-04','2027-11-04');

INSERT INTO schedule_payments (id,schedule_id,due_on,amount,currency,status,posted_on)
VALUES ('99999999-0000-0000-0000-000000000001','88888888-0000-0000-0000-000000000001',
        '2026-08-04',2775,'INR','POSTED','2026-08-04');

SELECT must_pass(70, 'the scheduled MIS payout posting as derived income',
  $q$INSERT INTO income_entries (user_id,origin,schedule_payment_id,kind,payer_name,received_on,
                                 gross_ct,currency,is_taxable)
     VALUES ('11111111-1111-1111-1111-111111111111','DERIVED','99999999-0000-0000-0000-000000000001',
             'INTEREST','India Post','2026-08-04',sm_encrypt('2775'),'INR',true)$q$);

SELECT must_fail(71, 'the SAME scheduled payment posting a second time',
  $q$INSERT INTO income_entries (user_id,origin,schedule_payment_id,kind,payer_name,received_on,
                                 gross_ct,currency,is_taxable)
     VALUES ('11111111-1111-1111-1111-111111111111','DERIVED','99999999-0000-0000-0000-000000000001',
             'INTEREST','India Post','2026-08-04',sm_encrypt('2775'),'INR',true)$q$);

SELECT must_fail(72, 'a DERIVED entry with no schedule payment behind it',
  $q$INSERT INTO income_entries (user_id,origin,kind,payer_name,received_on,gross_ct,currency,is_taxable)
     VALUES ('11111111-1111-1111-1111-111111111111','DERIVED','INTEREST','India Post',
             '2026-09-04',sm_encrypt('2775'),'INR',true)$q$);

SELECT must_fail(73, 'exempt income with no exemption cited',
  $q$INSERT INTO income_entries (user_id,origin,kind,payer_name,received_on,gross_ct,currency,is_taxable)
     VALUES ('11111111-1111-1111-1111-111111111111','MANUAL','INTEREST','Bank of Baroda',
             '2026-03-31',sm_encrypt('14696'),'INR',false)$q$);

SELECT must_pass(74, 'PPF interest as exempt income citing s.10(11)',
  $q$INSERT INTO income_entries (user_id,origin,kind,payer_name,received_on,gross_ct,currency,
                                 is_taxable,exemption_ref)
     VALUES ('11111111-1111-1111-1111-111111111111','MANUAL','INTEREST','Bank of Baroda',
             '2026-03-31',sm_encrypt('14696'),'INR',false,'10(11)')$q$);

SELECT must_fail(75, 'TDS amount recorded with no section',
  $q$INSERT INTO income_entries (user_id,origin,kind,payer_name,received_on,gross_ct,tds_ct,
                                 currency,is_taxable)
     VALUES ('11111111-1111-1111-1111-111111111111','MANUAL','PROFESSIONAL','Client',
             '2026-07-24',sm_encrypt('25000'),sm_encrypt('2500'),'INR',true)$q$);

-- =====================================================================
-- SCHEDULE FA — the calendar-year trap
-- =====================================================================
SELECT must_fail(80, 'a Schedule FA snapshot taken on 31 March',
  $q$INSERT INTO foreign_asset_snapshots (user_id,calendar_year,account_id,as_of,closing_value,
                                          peak_value,currency,inr_value,fx_rate_used)
     VALUES ('11111111-1111-1111-1111-111111111111',2026,'44444444-0000-0000-0000-000000000001',
             '2026-03-31',467.17,512.40,'USD',41308,88.42)$q$);

SELECT must_pass(81, 'a Schedule FA snapshot taken on 31 December',
  $q$INSERT INTO foreign_asset_snapshots (user_id,calendar_year,account_id,as_of,closing_value,
                                          peak_value,currency,inr_value,fx_rate_used)
     VALUES ('11111111-1111-1111-1111-111111111111',2026,'44444444-0000-0000-0000-000000000001',
             '2026-12-31',467.17,512.40,'USD',41308,88.42)$q$);

SELECT must_fail(82, 'a peak value lower than the closing value',
  $q$INSERT INTO foreign_asset_snapshots (user_id,calendar_year,account_id,as_of,closing_value,
                                          peak_value,currency,inr_value,fx_rate_used)
     VALUES ('11111111-1111-1111-1111-111111111111',2025,'44444444-0000-0000-0000-000000000002',
             '2025-12-31',500,400,'USD',44210,88.42)$q$);

-- =====================================================================
-- FX
-- =====================================================================
INSERT INTO fx_rates (base,quote,as_of,rate,source) VALUES
  ('USD','INR','2026-08-28',88.4200,'ECB'),
  ('AED','INR','2026-08-28',24.0700,'ECB');

SELECT must_fail(90, 'converting a currency with no rate on file',
  $q$SELECT fx_convert(100::money_amt,'AED'::ccy,'USD'::ccy,'2026-09-01'::date)$q$,
  'P0002');  -- plpgsql surfaces no_data_found as P0002, not SQL 02000

SELECT must_pass(91, 'weekend conversion falling back to the last known rate',
  $q$SELECT fx_convert(100::money_amt,'USD'::ccy,'INR'::ccy,'2026-08-30'::date)$q$);

-- =====================================================================
-- TAX LOTS
-- =====================================================================
INSERT INTO tax_lots (id,user_id,account_id,instrument_id,open_txn_id,opened_on,qty_opened,qty_remaining,cost_per_unit,currency)
VALUES
 ('aaaaaaaa-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000001','33333333-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000001','2024-03-11',3, 3, 3640.63,'INR'),
 ('aaaaaaaa-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','44444444-0000-0000-0000-000000000002','33333333-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000002','2025-09-12',10,10,3395.53,'INR');

SELECT must_fail(100, 'a lot with more remaining than it ever held',
  $q$UPDATE tax_lots SET qty_remaining = 5 WHERE id = 'aaaaaaaa-0000-0000-0000-000000000001'$q$);

SELECT must_fail(101, 'disposing more units than a lot contains',
  $q$INSERT INTO lot_disposals (lot_id,close_txn_id,disposed_on,qty_disposed,proceeds_per_unit,
                                cost_per_unit,currency,holding_days)
     VALUES ('aaaaaaaa-0000-0000-0000-000000000001','55555555-0000-0000-0000-000000000002',
             '2026-08-01',7,3890,3640.63,'INR',873)$q$);

-- =====================================================================
-- GOALS
-- =====================================================================
INSERT INTO goals (id,user_id,name,target_amount,currency)
VALUES ('bbbbbbbb-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Travel',100000,'INR'),
       ('bbbbbbbb-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','Education',300000,'INR');

SELECT must_fail(110, 'one account allocated over 100% across goals',
  $q$INSERT INTO goal_links (goal_id,account_id,weight) VALUES
     ('bbbbbbbb-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000001',70),
     ('bbbbbbbb-0000-0000-0000-000000000002','44444444-0000-0000-0000-000000000001',50)$q$);

\o
-- =====================================================================
-- RESULTS
-- =====================================================================
\echo ''
\echo '================ CONSTRAINT TEST RESULTS ================'
SELECT n, rpad(name, 56) AS test,
       CASE WHEN pass THEN 'PASS' ELSE '**FAIL**' END AS result,
       left(got, 46) AS detail
FROM _t ORDER BY n;

\echo ''
SELECT count(*) FILTER (WHERE pass)     AS passed,
       count(*) FILTER (WHERE NOT pass) AS failed,
       count(*)                          AS total
FROM _t;

\echo ''
\echo '======= DERIVED OUTPUT: the number the spreadsheet could not produce ======='
SELECT name, isin,
       quantity        AS units,
       round(cost_basis, 2) AS cost_basis,
       round(avg_cost, 4)   AS blended_avg_cost,
       broker_count
FROM v_positions_by_instrument
WHERE isin = 'INE018A01030';

\echo ''
\echo '======= Split positions (same ISIN, more than one broker) ======='
SELECT name, isin, quantity, round(avg_cost,2) AS avg_cost, broker_count FROM v_split_positions;
