/**
 * Broker CSV column maps.
 *
 * Every broker exports the same six facts under different headings. Keeping the
 * maps as data means adding a broker is a table entry, not a parser.
 */

export type CanonicalField =
  | "date"
  | "instrument"
  | "isin"
  | "quantity"
  | "price"
  | "amount"
  | "kind";

export type BrokerMap = {
  readonly id: string;
  readonly label: string;
  /** Canonical field → the header this broker uses for it. */
  readonly columns: Partial<Record<CanonicalField, string>>;
  /** How this broker spells buy and sell. */
  readonly kinds: Record<string, "buy" | "sell">;
  readonly dateFormat: string;
  readonly note: string;
};

export const BROKER_MAPS: readonly BrokerMap[] = [
  {
    id: "zerodha",
    label: "Zerodha (Console tradebook)",
    columns: {
      date: "trade_date",
      instrument: "symbol",
      isin: "isin",
      quantity: "quantity",
      price: "price",
      kind: "trade_type",
    },
    kinds: { buy: "buy", sell: "sell" },
    dateFormat: "YYYY-MM-DD",
    note: "Console exports one row per trade, not per order. Several rows can make up a single fill.",
  },
  {
    id: "icici-direct",
    label: "ICICI Direct (Equity transaction report)",
    columns: {
      date: "Transaction Date",
      instrument: "Stock Symbol",
      isin: "ISIN Code",
      quantity: "Quantity",
      price: "Rate",
      kind: "Action",
    },
    kinds: { Buy: "buy", Sell: "sell" },
    dateFormat: "DD-MMM-YYYY",
    note: "Brokerage and statutory charges are separate rows and must not be folded into the trade price.",
  },
  {
    id: "vested",
    label: "Vested (US trade history)",
    columns: {
      date: "Date",
      instrument: "Symbol",
      quantity: "Quantity",
      price: "Price",
      amount: "Amount",
      kind: "Side",
    },
    kinds: { BUY: "buy", SELL: "sell" },
    dateFormat: "MM/DD/YYYY",
    note: "Quantities are fractional to six places and amounts are in USD — the FX rate applied is the one dated on the trade, not today's.",
  },
  {
    id: "coindcx",
    label: "CoinDCX (Trade history)",
    columns: {
      date: "created_at",
      instrument: "market",
      quantity: "total_quantity",
      price: "avg_price",
      kind: "side",
    },
    kinds: { buy: "buy", sell: "sell" },
    dateFormat: "ISO 8601",
    note: "Quantities run to eight decimal places. Rounding them to two loses a real position.",
  },
  {
    id: "cams-cas",
    label: "CAMS / KFintech consolidated statement",
    columns: {
      date: "Date",
      instrument: "Scheme Name",
      isin: "ISIN",
      quantity: "Units",
      price: "NAV",
      amount: "Amount",
      kind: "Transaction Type",
    },
    kinds: { Purchase: "buy", Redemption: "sell" },
    dateFormat: "DD-MMM-YYYY",
    note: "A CAS covers every folio at both registrars in one file, which is why it is the fastest way to seed the fund sleeve.",
  },
];

export function mapperFor(id: string): BrokerMap | null {
  return BROKER_MAPS.find((map) => map.id === id) ?? null;
}

/** Rename a broker's headers to canonical ones, leaving unknown columns alone. */
export function toCanonicalRow(
  row: Record<string, string>,
  map: BrokerMap,
): Partial<Record<CanonicalField, string>> {
  const out: Partial<Record<CanonicalField, string>> = {};
  for (const [field, header] of Object.entries(map.columns) as [CanonicalField, string][]) {
    if (header in row) out[field] = row[header];
  }
  return out;
}
