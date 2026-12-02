-- =====================================================================
-- Super Money — 011 · Positions and values as of any past date
--
-- Nothing here stores a value. Quantity on a date comes from the ledger
-- (tax_lots only describe the present); value on a date is that quantity
-- × the latest close on or before the date × the FX rate on the date.
-- networth_snapshots remains the only materialisation, and it is rebuilt
-- from these functions.
--
-- Every function is SECURITY INVOKER, so forced RLS on transactions and
-- tax_lots applies; each also filters on p_user explicitly, so it stays
-- correct when run by a role that bypasses RLS (the table owner, a
-- maintenance script).
-- =====================================================================

-- The portfolio category of an instrument. The same mapping the nightly
-- snapshot has always used, in one place.
CREATE OR REPLACE FUNCTION instrument_category(p_kind instrument_kind, p_country char(2))
RETURNS asset_class LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN p_kind = 'MUTUAL_FUND' THEN 'MUTUAL_FUNDS'::asset_class
    WHEN p_kind IN ('BOND','SGB') THEN 'BONDS'::asset_class
    WHEN p_kind = 'CRYPTO' THEN 'CRYPTO'::asset_class
    WHEN p_kind IN ('EQUITY','ETF','REIT') AND p_country = 'IN' THEN 'EQUITY_IN'::asset_class
    WHEN p_kind IN ('EQUITY','ETF','REIT') AND p_country = 'US' THEN 'EQUITY_US'::asset_class
    WHEN p_kind IN ('EQUITY','ETF','REIT') AND p_country = 'AE' THEN 'EQUITY_AE'::asset_class
    ELSE 'OTHER'::asset_class
  END;
$$;

-- Quantity held at the end of p_on: the signed sum of every ledger row up
-- to that date. A reversed transaction and its REVERSAL are both left out,
-- so a corrected mistake never existed on any date, which matches what
-- rebuild_lots does. BONUS and SPLIT rows are ledger rows, so corporate
-- actions are already in the quantity.
CREATE OR REPLACE FUNCTION position_qty_at(p_user uuid, p_instrument uuid, p_on date)
RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT COALESCE(sum(t.quantity), 0)
    FROM transactions t
   WHERE t.user_id = p_user
     AND t.instrument_id = p_instrument
     AND t.trade_date <= p_on
     AND t.txn_type <> 'REVERSAL'
     AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.reverses_id = t.id);
$$;

-- One row per held instrument per calendar day in [p_from, p_to].
--
--   value_inr = quantity × close on the latest trade_date ≤ day × fx_rate_at(day)
--
-- A weekend or holiday carries the last close forward; stale_price says
-- the close used is more than 5 days old. With no close at all, value_inr
-- is NULL and missing_price is true. It is never 0, which would silently
-- drop the holding from a total. adj_close is never used here.
CREATE OR REPLACE FUNCTION holding_value_daily(p_user uuid, p_from date, p_to date)
RETURNS TABLE (
  instrument_id  uuid,
  on_date        date,
  quantity       numeric,
  close          numeric,
  close_date     date,
  price_currency text,
  source         price_source,
  staleness      freshness,
  fx_rate        numeric,
  value_inr      numeric,
  cost_basis_inr numeric,
  missing_price  boolean,
  missing_fx     boolean,
  stale_price    boolean
) LANGUAGE sql STABLE AS $$
  WITH live AS (
    SELECT t.instrument_id, t.trade_date, t.quantity
      FROM transactions t
     WHERE t.user_id = p_user
       AND t.instrument_id IS NOT NULL
       AND t.quantity <> 0
       AND t.txn_type <> 'REVERSAL'
       AND t.trade_date <= p_to
       AND NOT EXISTS (SELECT 1 FROM transactions r WHERE r.reverses_id = t.id)
  ), deltas AS (
    SELECT l.instrument_id, l.trade_date, sum(l.quantity) AS q
      FROM live l GROUP BY l.instrument_id, l.trade_date
  ), spans AS (
    SELECT d.instrument_id, GREATEST(p_from, min(d.trade_date)) AS first_day
      FROM deltas d GROUP BY d.instrument_id
     HAVING GREATEST(p_from, min(d.trade_date)) <= p_to
  ), opening AS (
    SELECT s.instrument_id, s.first_day,
           COALESCE((SELECT sum(d.q) FROM deltas d
                      WHERE d.instrument_id = s.instrument_id
                        AND d.trade_date < s.first_day), 0) AS q
      FROM spans s
  ), days AS (
    SELECT o.instrument_id, g::date AS on_date, o.q AS opening_q
      FROM opening o,
           generate_series(o.first_day, p_to, interval '1 day') g
  ), positions AS (
    SELECT dy.instrument_id, dy.on_date,
           dy.opening_q + sum(COALESCE(dl.q, 0)) OVER (
             PARTITION BY dy.instrument_id ORDER BY dy.on_date
           ) AS quantity
      FROM days dy
      LEFT JOIN deltas dl
        ON dl.instrument_id = dy.instrument_id AND dl.trade_date = dy.on_date
  )
  SELECT p.instrument_id,
         p.on_date,
         p.quantity,
         c.close,
         c.trade_date,
         trim(c.currency::text),
         c.source,
         c.staleness,
         fx.rate,
         CASE WHEN c.close IS NOT NULL AND fx.rate IS NOT NULL
              THEN round(p.quantity * c.close * fx.rate, 6) END,
         cost.cost_basis_inr,
         c.close IS NULL,
         c.close IS NOT NULL AND fx.rate IS NULL,
         COALESCE(c.trade_date < p.on_date - 5, false)
    FROM positions p
    LEFT JOIN LATERAL (
      SELECT pd.close, pd.trade_date, pd.currency, pd.source, pd.staleness
        FROM price_daily pd
       WHERE pd.instrument_id = p.instrument_id AND pd.trade_date <= p.on_date
       ORDER BY pd.trade_date DESC
       LIMIT 1
    ) c ON true
    LEFT JOIN LATERAL (
      SELECT fx_rate_at(c.currency, 'INR', p.on_date) AS rate
    ) fx ON true
    -- FIFO cost of what was still open at the end of the day, at the FX
    -- rate of each lot's own trade date. NULL, not an understated sum, if
    -- any lot has no rate.
    LEFT JOIN LATERAL (
      SELECT CASE WHEN bool_or(lr.rate IS NULL) THEN NULL
                  ELSE COALESCE(round(sum(lr.open_qty * lr.cost_per_unit * lr.rate), 6), 0)
             END AS cost_basis_inr
        FROM (
          SELECT l.qty_opened - COALESCE((
                   SELECT sum(ld.qty_disposed) FROM lot_disposals ld
                    WHERE ld.lot_id = l.id AND ld.disposed_on <= p.on_date), 0) AS open_qty,
                 l.cost_per_unit,
                 fx_rate_at(l.currency, 'INR', l.opened_on) AS rate
            FROM tax_lots l
           WHERE l.user_id = p_user
             AND l.instrument_id = p.instrument_id
             AND l.opened_on <= p.on_date
        ) lr
    ) cost ON true
   WHERE p.quantity <> 0;
$$;

COMMENT ON FUNCTION holding_value_daily(uuid, date, date) IS
  'Per-holding value for every day in a range, computed when asked and never '
  'stored. Closes carry forward over non-trading days; missing_price is set '
  'rather than returning 0.';
