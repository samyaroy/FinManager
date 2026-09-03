/**
 * Every cache key in one file.
 *
 * Keys live here rather than at each call site so an invalidation can be found
 * by reading one list: recording balances has to invalidate the balance history,
 * the accounts list, the net worth figure and the trend, and that fan-out is
 * only reviewable if the keys are in one place.
 */

export const queryKeys = {
  networth: {
    all: ["networth"] as const,
    summary: () => [...queryKeys.networth.all, "summary"] as const,
    trend: () => [...queryKeys.networth.all, "trend"] as const,
    allocation: () => [...queryKeys.networth.all, "allocation"] as const,
    attention: () => [...queryKeys.networth.all, "attention"] as const,
  },
  providers: {
    health: ["providers", "health"] as const,
    fx: ["providers", "fx"] as const,
  },
  holdings: {
    all: ["holdings"] as const,
    list: (categoryKey?: string) => [...queryKeys.holdings.all, categoryKey ?? "*"] as const,
  },
  brokers: {
    all: ["brokers"] as const,
    rollup: () => [...queryKeys.brokers.all, "rollup"] as const,
    splits: () => [...queryKeys.brokers.all, "splits"] as const,
    reconciliation: () => [...queryKeys.brokers.all, "reconciliation"] as const,
  },
  accounts: {
    all: ["accounts"] as const,
    list: () => [...queryKeys.accounts.all, "list"] as const,
  },
  balances: {
    all: ["balances"] as const,
    history: () => [...queryKeys.balances.all, "history"] as const,
  },
  deposits: ["deposits"] as const,
  bonds: ["bonds"] as const,
  ppf: ["ppf"] as const,
  mutualFunds: ["mutual-funds"] as const,
  otherAssets: ["other-assets"] as const,
  physicalAssets: ["physical-assets"] as const,
  policies: ["policies"] as const,
  creditCards: ["credit-cards"] as const,
  transactions: {
    all: ["transactions"] as const,
    list: () => [...queryKeys.transactions.all, "list"] as const,
  },
  calendar: ["calendar"] as const,
  income: {
    all: ["income"] as const,
    log: (fy: string) => [...queryKeys.income.all, "log", fy] as const,
    summary: (fy: string) => [...queryKeys.income.all, "summary", fy] as const,
  },
  schedules: {
    all: ["schedules"] as const,
    list: () => [...queryKeys.schedules.all, "list"] as const,
    payments: () => [...queryKeys.schedules.all, "payments"] as const,
  },
  tax: {
    all: ["tax"] as const,
    sources: (fy: string) => [...queryKeys.tax.all, "sources", fy] as const,
    advance: (fy: string) => [...queryKeys.tax.all, "advance", fy] as const,
    foreignAssets: (cy: number) => [...queryKeys.tax.all, "foreign-assets", cy] as const,
    documents: (fy: string) => [...queryKeys.tax.all, "documents", fy] as const,
  },
} as const;

/** What "record today's balances" has to invalidate. */
export const BALANCE_WRITE_INVALIDATIONS = [
  queryKeys.balances.all,
  queryKeys.accounts.all,
  queryKeys.networth.all,
] as const;

/** What logging income has to invalidate. */
export const INCOME_WRITE_INVALIDATIONS = [queryKeys.income.all, queryKeys.tax.all] as const;
