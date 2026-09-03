/**
 * The boundary where wire types become domain types.
 *
 * Decimal strings become branded `Money` here and nowhere else. Everything
 * downstream of this file is incapable of doing float arithmetic on a rupee,
 * because it never holds a `number` in the first place.
 */

import { money, type Money } from "@/money/Money";
import { quantity, type Quantity } from "@/money/Quantity";
import { priced, type Priced, type SourceStatus } from "@/domain/freshness";
import type { Holding, Instrument } from "@/domain/instrument";
import type { FxRate, FxRates } from "@/money/fx";
import type {
  FxRateDTO,
  HoldingDTO,
  InstrumentDTO,
  MoneyDTO,
  PricedDTO,
  ProviderHealthDTO,
} from "./schema";

export function parseMoney(dto: MoneyDTO): Money {
  return money(dto.amount, dto.currency);
}

/** For nullable money columns: null stays null so the cell renders `—`, not `₹0`. */
export function parseMoneyOrNull(dto: MoneyDTO | null | undefined): Money | null {
  return dto ? parseMoney(dto) : null;
}

export function parseQuantity(raw: string): Quantity {
  return quantity(raw);
}

export function parsePriced(dto: PricedDTO): Priced<Money> {
  return priced(parseMoney(dto.price), dto.source, dto.asOf, dto.provider);
}

export function parseInstrument(dto: InstrumentDTO): Instrument {
  return { ...dto };
}

export function parseHolding(dto: HoldingDTO): Holding {
  return {
    id: dto.id,
    instrument: parseInstrument(dto.instrument),
    broker: dto.broker,
    quantity: parseQuantity(dto.quantity),
    averageCost: parseMoney(dto.averageCost),
    invested: parseMoney(dto.invested),
    price: parsePriced(dto.price),
    valueInr: parseMoney(dto.valueInr),
    valueNative: parseMoney(dto.valueNative),
    unrealised: parseMoney(dto.unrealised),
    unrealisedPct: dto.unrealisedPct,
    dayChange: parseMoney(dto.dayChange),
    dayChangePct: dto.dayChangePct,
  };
}

export function parseFxRates(rows: FxRateDTO[]): FxRates {
  const base: Record<string, FxRate> = {};
  for (const row of rows) {
    base[row.currency] = { currency: row.currency, inrPerUnit: row.inrPerUnit, asOf: row.asOf };
  }
  return base as unknown as FxRates;
}

export function parseSourceStatus(dto: ProviderHealthDTO): SourceStatus {
  return {
    provider: dto.provider,
    label: dto.label,
    source: dto.source,
    asOf: dto.asOf,
    failedSince: dto.failedSince ?? null,
  };
}
