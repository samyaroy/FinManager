-- =====================================================================
-- Super Money — 003 · The ledger
--
-- transactions is the ONLY source of truth. Holdings, cost basis and
-- every category total are derived from it. It is append-only: a mistake
-- is corrected by posting a reversal, never by editing history.
-- =====================================================================

CREATE TABLE transactions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  account_id     uuid NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  instrument_id  uuid REFERENCES instruments(id) ON DELETE RESTRICT,

  txn_type       txn_type NOT NULL,

  -- Signed. Positive increases the position, negative decreases it.
  quantity       qty       NOT NULL DEFAULT 0,
  price          money_amt,                     -- per unit, in `currency`
  -- Signed. Positive is cash in, negative is cash out.
  cash_delta     money_amt NOT NULL DEFAULT 0,
  fees           money_amt NOT NULL DEFAULT 0,
  taxes          money_amt NOT NULL DEFAULT 0,
  currency       ccy NOT NULL REFERENCES currencies(code),

  trade_date     date NOT NULL,
  settle_date    date,

  -- Idempotency for re-imported broker files.
  source_ref     text,
  import_batch_id uuid,

  reverses_id    uuid REFERENCES transactions(id),
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),

  -- ---- sign conventions, enforced ----
  -- Makes "a SELL that increased my cash and my quantity" unrepresentable.
  CONSTRAINT txn_sign_convention CHECK (
    CASE txn_type
      WHEN 'BUY'          THEN quantity > 0 AND cash_delta < 0
      WHEN 'SIP'          THEN quantity > 0 AND cash_delta < 0
      WHEN 'SELL'         THEN quantity < 0 AND cash_delta > 0
      WHEN 'DIVIDEND'     THEN quantity = 0 AND cash_delta > 0
      WHEN 'INTEREST'     THEN quantity = 0 AND cash_delta > 0
      WHEN 'BONUS'        THEN quantity > 0 AND cash_delta = 0
      WHEN 'SPLIT'        THEN quantity <> 0 AND cash_delta = 0
      WHEN 'DEPOSIT'      THEN quantity = 0 AND cash_delta > 0
      WHEN 'WITHDRAWAL'   THEN quantity = 0 AND cash_delta < 0
      WHEN 'FEE'          THEN quantity = 0 AND cash_delta < 0
      WHEN 'TAX'          THEN quantity = 0 AND cash_delta < 0
      WHEN 'TRANSFER_IN'  THEN quantity > 0
      WHEN 'TRANSFER_OUT' THEN quantity < 0
      WHEN 'REVERSAL'     THEN true
    END
  ),

  -- Anything that moves a position needs to say which instrument.
  CONSTRAINT txn_instrument_required CHECK (
    txn_type IN ('DEPOSIT','WITHDRAWAL','FEE','TAX','REVERSAL')
    OR instrument_id IS NOT NULL
  ),

  -- A priced trade needs a price; a corporate action does not.
  CONSTRAINT txn_price_required CHECK (
    txn_type NOT IN ('BUY','SELL','SIP') OR (price IS NOT NULL AND price > 0)
  ),

  CONSTRAINT txn_fees_nonneg   CHECK (fees >= 0 AND taxes >= 0),
  CONSTRAINT txn_settle_after  CHECK (settle_date IS NULL OR settle_date >= trade_date),
  CONSTRAINT txn_no_self_rev   CHECK (id <> reverses_id),
  CONSTRAINT txn_reversal_shape CHECK (
    (txn_type = 'REVERSAL') = (reverses_id IS NOT NULL)
  ),

  -- Trades cannot be dated into the future. Catches a mistyped year,
  -- which is the most common manual-entry error.
  CONSTRAINT txn_not_future CHECK (trade_date <= CURRENT_DATE + 1)
);

-- Re-importing the same broker CSV must be a no-op, not a duplicate book.
CREATE UNIQUE INDEX transactions_source_ref_unique
  ON transactions (account_id, source_ref) WHERE source_ref IS NOT NULL;

-- A transaction can be reversed at most once.
CREATE UNIQUE INDEX transactions_reverses_unique
  ON transactions (reverses_id) WHERE reverses_id IS NOT NULL;

CREATE INDEX transactions_position_idx
  ON transactions (user_id, instrument_id, account_id, trade_date);
CREATE INDEX transactions_date_idx ON transactions (user_id, trade_date DESC);
CREATE INDEX transactions_fy_idx   ON transactions (user_id, indian_fy(trade_date));
CREATE INDEX transactions_batch_idx
  ON transactions (import_batch_id) WHERE import_batch_id IS NOT NULL;

-- ---------------------------------------------------------------------
-- Append-only enforcement. Financial history is not editable; a wrong
-- entry is corrected by a REVERSAL that both rows preserve.
-- ---------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ledger_append_only()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION
      'transactions are append-only: post a REVERSAL for % instead of deleting it', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;

  IF ROW(NEW.user_id, NEW.account_id, NEW.instrument_id, NEW.txn_type,
         NEW.quantity, NEW.price, NEW.cash_delta, NEW.fees, NEW.taxes,
         NEW.currency, NEW.trade_date)
     IS DISTINCT FROM
     ROW(OLD.user_id, OLD.account_id, OLD.instrument_id, OLD.txn_type,
         OLD.quantity, OLD.price, OLD.cash_delta, OLD.fees, OLD.taxes,
         OLD.currency, OLD.trade_date)
  THEN
    RAISE EXCEPTION
      'financial fields of posted transaction % are immutable; post a REVERSAL', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;

  RETURN NEW;   -- note and settle_date remain editable
END; $$;

CREATE TRIGGER transactions_append_only
  BEFORE UPDATE OR DELETE ON transactions
  FOR EACH ROW EXECUTE FUNCTION ledger_append_only();

-- The reversal must be the exact mirror of what it reverses. Enforced as
-- a CONSTRAINT TRIGGER so it can read the referenced row.
CREATE OR REPLACE FUNCTION check_reversal_mirrors()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE orig transactions%ROWTYPE;
BEGIN
  IF NEW.reverses_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO orig FROM transactions WHERE id = NEW.reverses_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'reversal target % does not exist', NEW.reverses_id;
  END IF;
  IF NEW.quantity <> -orig.quantity OR NEW.cash_delta <> -orig.cash_delta
     OR NEW.account_id <> orig.account_id
     OR NEW.instrument_id IS DISTINCT FROM orig.instrument_id
     OR NEW.currency <> orig.currency THEN
    RAISE EXCEPTION
      'a REVERSAL must exactly mirror transaction % (same account, instrument and currency; negated quantity and cash)',
      orig.id USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END; $$;

CREATE CONSTRAINT TRIGGER transactions_reversal_mirrors
  AFTER INSERT ON transactions
  DEFERRABLE INITIALLY IMMEDIATE
  FOR EACH ROW EXECUTE FUNCTION check_reversal_mirrors();

COMMENT ON TABLE transactions IS
  'Append-only. Holdings, cost basis and category totals are derived from '
  'this table and stored nowhere else — which is why the summary and the '
  'detail can never disagree the way they did in the spreadsheet.';

-- ---------------------------------------------------------------------
-- Tax lots — FIFO, derived from transactions and fully recomputable.
-- Kept as a table rather than a view because disposal matching is
-- order-dependent and too expensive to redo on every page load.
-- ---------------------------------------------------------------------

CREATE TABLE tax_lots (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id     uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  instrument_id  uuid NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  open_txn_id    uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,

  opened_on      date NOT NULL,
  qty_opened     qty NOT NULL CHECK (qty_opened > 0),
  qty_remaining  qty NOT NULL CHECK (qty_remaining >= 0),
  cost_per_unit  money_amt NOT NULL CHECK (cost_per_unit >= 0),
  currency       ccy NOT NULL REFERENCES currencies(code),

  CONSTRAINT lot_remaining_le_opened CHECK (qty_remaining <= qty_opened),
  CONSTRAINT lot_one_per_open_txn UNIQUE (open_txn_id)
);

CREATE INDEX tax_lots_fifo_idx
  ON tax_lots (user_id, instrument_id, account_id, opened_on, id)
  WHERE qty_remaining > 0;

-- Each disposal links a SELL to the lot(s) it consumed. Supports one sell
-- spanning several lots and one lot being closed by several sells.
CREATE TABLE lot_disposals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lot_id         uuid NOT NULL REFERENCES tax_lots(id) ON DELETE CASCADE,
  close_txn_id   uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  disposed_on    date NOT NULL,
  qty_disposed   qty NOT NULL CHECK (qty_disposed > 0),
  proceeds_per_unit money_amt NOT NULL CHECK (proceeds_per_unit >= 0),
  cost_per_unit  money_amt NOT NULL CHECK (cost_per_unit >= 0),
  currency       ccy NOT NULL REFERENCES currencies(code),

  -- Derived, so the tax view never re-derives it inconsistently.
  holding_days   int NOT NULL CHECK (holding_days >= 0),
  gain           money_amt GENERATED ALWAYS AS
                   ((proceeds_per_unit - cost_per_unit) * qty_disposed) STORED,

  CONSTRAINT disposal_unique_per_lot_txn UNIQUE (lot_id, close_txn_id)
);

CREATE INDEX lot_disposals_date_idx ON lot_disposals (disposed_on);

-- The sum of disposals against a lot can never exceed what the lot held.
CREATE OR REPLACE FUNCTION check_lot_not_overdrawn()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE opened qty; disposed qty;
BEGIN
  SELECT qty_opened INTO opened FROM tax_lots WHERE id = NEW.lot_id;
  SELECT COALESCE(SUM(qty_disposed), 0) INTO disposed
    FROM lot_disposals WHERE lot_id = NEW.lot_id;
  IF disposed > opened THEN
    RAISE EXCEPTION
      'disposals against lot % total % but the lot only held %',
      NEW.lot_id, disposed, opened USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END; $$;

CREATE CONSTRAINT TRIGGER lot_disposals_not_overdrawn
  AFTER INSERT OR UPDATE ON lot_disposals
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_lot_not_overdrawn();
