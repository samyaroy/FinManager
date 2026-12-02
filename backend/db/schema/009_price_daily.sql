-- =====================================================================
-- Super Money — 009 · Daily closes, kept forever
--
-- price_snapshots holds ticks and is pruned by dropping old partitions;
-- price_daily holds one canonical end-of-day close per instrument per
-- trading day and is never pruned. It is small (a few hundred instruments
-- × ~250 trading days a year), so it is not partitioned.
-- =====================================================================

CREATE TABLE price_daily (
  instrument_id uuid NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  -- The MARKET's date (IST for NSE/BSE, New York for US, UTC for crypto,
  -- the date printed on an NAV), never the date it was fetched.
  trade_date    date NOT NULL,
  -- Unadjusted, as traded. Value is close × ledger quantity.
  close         money_amt NOT NULL,
  -- Split/dividend adjusted, for return series only. Never multiplied by a
  -- ledger quantity: the ledger already records splits and bonuses.
  adj_close     money_amt,
  currency      ccy NOT NULL REFERENCES currencies(code),
  source        price_source NOT NULL,
  staleness     freshness NOT NULL,
  fetched_at    timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (instrument_id, trade_date),
  CONSTRAINT price_daily_close_positive CHECK (close > 0),
  CONSTRAINT price_daily_adj_positive CHECK (adj_close IS NULL OR adj_close > 0),
  CONSTRAINT price_daily_not_future CHECK (trade_date <= CURRENT_DATE + 1),
  -- A daily close is by definition not a live tick.
  CONSTRAINT price_daily_never_live CHECK (staleness <> 'LIVE'),
  -- A computed mark says so in both columns, so nothing downstream can
  -- render a derived gold estimate as an exchange close.
  CONSTRAINT price_daily_derived_consistent CHECK (
    (source = 'DERIVED') = (staleness = 'DERIVED')
  )
);

-- No separate (instrument_id, trade_date DESC) index: the primary key is
-- that index, and a b-tree serves the "latest close on or before D"
-- lookup by scanning it backwards.

COMMENT ON TABLE price_daily IS
  'One end-of-day close per instrument per trading day. Rows exist only for '
  'days the market traded; carrying a price over weekends and holidays happens '
  'at read time. No RLS: public market data, like the other price tables.';

-- The same rule as account_snapshots: fixing this week's close is routine,
-- rewriting last year's is a deliberate act. Inserting an old row is fine,
-- because that is what backfill does; changing or deleting one is not.
CREATE OR REPLACE FUNCTION guard_price_daily_amendment()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.trade_date < CURRENT_DATE - 7
     AND COALESCE(current_setting('app.allow_backdated_amend', true), 'off') <> 'on' THEN
    RAISE EXCEPTION
      'refusing to amend the % close for instrument % — set app.allow_backdated_amend to proceed',
      OLD.trade_date, OLD.instrument_id USING ERRCODE = 'restrict_violation';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;   -- returning NEW (NULL) here would silently cancel the delete
  END IF;
  RETURN NEW;
END; $$;

CREATE TRIGGER price_daily_guard
  BEFORE UPDATE OR DELETE ON price_daily
  FOR EACH ROW EXECUTE FUNCTION guard_price_daily_amendment();
