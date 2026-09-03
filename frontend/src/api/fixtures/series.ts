/**
 * Time series: net worth trend and the append-only balance history.
 *
 * Balances are a series, not a cell that gets overwritten (PRODUCT.md §1) —
 * hence one row per account per month rather than a single current figure.
 */

import type { BalancePointDTO, TrendPointDTO } from "../schema";
import { ACCOUNTS } from "./portfolio";
import { m, monthKey, seeded } from "./helpers";

/** Twelve monthly net-worth points, oldest first. */
export const NET_WORTH_TREND: TrendPointDTO[] = Array.from({ length: 13 }, (_, i) => {
  const back = 12 - i;
  // A rising line with realistic monthly wobble, landing on the current total.
  const base = 8_240_000 + (10_852_000 - 8_240_000) * (i / 12);
  const wobble = (seeded(i + 7) - 0.5) * 240_000;
  const value = back === 0 ? 10_852_000 : base + wobble;
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - back);
  return { date: d.toISOString().slice(0, 10), value: m(Math.round(value)) };
});

/**
 * Monthly balance snapshots per account. The dominant account (the salary
 * account) is what the stacked band chart separates out.
 */
export const BALANCE_HISTORY: BalancePointDTO[] = ACCOUNTS.flatMap((account) =>
  Array.from({ length: 12 }, (_, i) => {
    const back = 11 - i;
    const current = Number(account.balance.amount);
    const drift = 1 - back * 0.021 + (seeded(i + account.id.length) - 0.5) * 0.12;
    const balance = back === 0 ? current : Math.max(0, current * drift);
    return {
      month: monthKey(back),
      accountId: account.id,
      balance: m(Math.round(balance)),
    };
  }),
);
