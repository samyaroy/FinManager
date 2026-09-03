/**
 * The categories that aren't market-priced positions.
 *
 * `holdings.ts` covers anything with a live or delayed quote. Deposits, bonds,
 * PPF, funds held at a registrar, physical assets and cards are valued from
 * their own terms or from a hand-entered figure, so they have their own shapes
 * and their own hooks rather than being forced through `Holding`.
 */

import { useQuery } from "@tanstack/react-query";
import { request } from "../client";
import { queryKeys } from "../queryKeys";
import { parseMoney, parsePriced } from "../parse";
import { quantity, type Quantity } from "@/money/Quantity";
import type { Money } from "@/money/Money";
import type { Priced } from "@/domain/freshness";
import type {
  BondDTO,
  CreditCardDTO,
  DepositDTO,
  MutualFundDTO,
  OtherAssetDTO,
  PhysicalAssetDTO,
  PpfDTO,
} from "../schema";

export type Deposit = Omit<DepositDTO, "principal" | "maturityValue"> & {
  principal: Money;
  maturityValue: Money;
};

export function useDeposits() {
  return useQuery({
    queryKey: queryKeys.deposits,
    queryFn: async (): Promise<Deposit[]> => {
      const rows = await request<DepositDTO[]>("/v1/deposits");
      return rows.map((r) => ({
        ...r,
        principal: parseMoney(r.principal),
        maturityValue: parseMoney(r.maturityValue),
      }));
    },
  });
}

export type Bond = Omit<BondDTO, "invested" | "current" | "units"> & {
  invested: Money;
  current: Money;
  units: Quantity;
};

export function useBonds() {
  return useQuery({
    queryKey: queryKeys.bonds,
    queryFn: async (): Promise<Bond[]> => {
      const rows = await request<BondDTO[]>("/v1/bonds");
      return rows.map((r) => ({
        ...r,
        invested: parseMoney(r.invested),
        current: parseMoney(r.current),
        units: quantity(r.units),
      }));
    },
  });
}

export type PpfAccount = Omit<PpfDTO, "balance" | "contributedThisFy"> & {
  balance: Money;
  contributedThisFy: Money;
};

export function usePpf() {
  return useQuery({
    queryKey: queryKeys.ppf,
    queryFn: async (): Promise<PpfAccount[]> => {
      const rows = await request<PpfDTO[]>("/v1/ppf");
      return rows.map((r) => ({
        ...r,
        balance: parseMoney(r.balance),
        contributedThisFy: parseMoney(r.contributedThisFy),
      }));
    },
  });
}

export type MutualFund = Omit<
  MutualFundDTO,
  "invested" | "current" | "gain" | "nav" | "units"
> & {
  invested: Money;
  current: Money;
  gain: Money;
  nav: Priced<Money>;
  units: Quantity;
};

export function useMutualFunds() {
  return useQuery({
    queryKey: queryKeys.mutualFunds,
    queryFn: async (): Promise<MutualFund[]> => {
      const rows = await request<MutualFundDTO[]>("/v1/mutual-funds");
      return rows.map((r) => ({
        ...r,
        invested: parseMoney(r.invested),
        current: parseMoney(r.current),
        gain: parseMoney(r.gain),
        nav: parsePriced(r.nav),
        units: quantity(r.units),
      }));
    },
  });
}

export type OtherAsset = Omit<OtherAssetDTO, "value"> & { value: Money };

export function useOtherAssets() {
  return useQuery({
    queryKey: queryKeys.otherAssets,
    queryFn: async (): Promise<OtherAsset[]> => {
      const rows = await request<OtherAssetDTO[]>("/v1/other-assets");
      return rows.map((r) => ({ ...r, value: parseMoney(r.value) }));
    },
  });
}

export type PhysicalAsset = Omit<PhysicalAssetDTO, "paid" | "valueNow" | "change"> & {
  paid: Money;
  valueNow: Money;
  change: Money;
};

export function usePhysicalAssets(kind?: "vehicle" | "jewellery") {
  return useQuery({
    queryKey: [...queryKeys.physicalAssets, kind ?? "*"],
    queryFn: async (): Promise<PhysicalAsset[]> => {
      const rows = await request<PhysicalAssetDTO[]>("/v1/physical-assets");
      return rows
        .filter((r) => !kind || r.kind === kind)
        .map((r) => ({
          ...r,
          paid: parseMoney(r.paid),
          valueNow: parseMoney(r.valueNow),
          change: parseMoney(r.change),
        }));
    },
  });
}

export type CreditCard = Omit<CreditCardDTO, "limit" | "utilised" | "available"> & {
  limit: Money;
  utilised: Money;
  available: Money;
};

export function useCreditCards() {
  return useQuery({
    queryKey: queryKeys.creditCards,
    queryFn: async (): Promise<CreditCard[]> => {
      const rows = await request<CreditCardDTO[]>("/v1/credit-cards");
      return rows.map((r) => ({
        ...r,
        limit: parseMoney(r.limit),
        utilised: parseMoney(r.utilised),
        available: parseMoney(r.available),
      }));
    },
  });
}
