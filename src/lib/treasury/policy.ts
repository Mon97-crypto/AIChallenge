import { rupees, type Paise } from "../money";
import type { BudgetCategory, SpendCategory } from "./types";

/** Founder-controlled initial allocation. Parts of the 100,000 paise, not extra money. */
export const INITIAL_CONTRIBUTION: Paise = 100_000;
export const INITIAL_ALLOCATION = {
  PROTECTED_RESERVE: 40_000,
  AI: 30_000,
  GROWTH: 20_000,
  CONTINGENCY: 10_000,
} as const;

/** Daily discretionary cap tiers, keyed on reconciled retained capital (paise). */
export const DAILY_CAP_TIERS: ReadonlyArray<{ minCapital: Paise; dailyCap: Paise }> = [
  { minCapital: rupees(50_000), dailyCap: rupees(300) },
  { minCapital: rupees(25_000), dailyCap: rupees(150) },
  { minCapital: rupees(10_000), dailyCap: rupees(75) },
  { minCapital: rupees(5_000), dailyCap: rupees(30) },
  { minCapital: rupees(2_500), dailyCap: rupees(15) },
  { minCapital: rupees(1_000), dailyCap: rupees(5) },
  { minCapital: rupees(500), dailyCap: rupees(2) },
  { minCapital: 0, dailyCap: 0 },
];

export function dailyCapForCapital(capital: Paise): Paise {
  for (const t of DAILY_CAP_TIERS) if (capital >= t.minCapital) return t.dailyCap;
  return 0;
}

export interface SpendingPolicy {
  maxCostPerRequest: Paise;
  maxRequestsPerDay: number;
  maxConcurrentReservations: number;
  maxCostPerExperiment: Paise;
  maxRetries: number;
  maxTokensPerRequest: number;
  /** Per-category daily / weekly ceilings, in paise (upper bounds, not targets). */
  dailyCategoryLimit: Partial<Record<SpendCategory, Paise>>;
  weeklyCategoryLimit: Partial<Record<SpendCategory, Paise>>;
  /** Per-provider daily ceilings. Unknown providers are denied. */
  providerDailyLimit: Record<string, Paise>;
  reservationTtlMs: number;
  /** Cash that must remain after every discretionary spend. */
  minOperatingBuffer: Paise;
  protectedReserve: Paise;
}

export const DEFAULT_POLICY: SpendingPolicy = {
  maxCostPerRequest: 50, // ₹0.50
  maxRequestsPerDay: 200,
  maxConcurrentReservations: 3,
  maxCostPerExperiment: 5_000,
  maxRetries: 2,
  maxTokensPerRequest: 8_000,
  dailyCategoryLimit: { AI_PROCESSING: 300, MARKETING: 0, HOSTING: 0, OTHER: 0 },
  weeklyCategoryLimit: { AI_PROCESSING: 1_500, MARKETING: 0, HOSTING: 0, OTHER: 0 },
  providerDailyLimit: { gemini: 300, openai: 300, anthropic: 300, razorpay_fees: 0 },
  reservationTtlMs: 5 * 60_000,
  minOperatingBuffer: INITIAL_ALLOCATION.CONTINGENCY,
  protectedReserve: INITIAL_ALLOCATION.PROTECTED_RESERVE,
};

/** Which budget bucket a spend category draws from. */
export const BUDGET_FOR: Record<SpendCategory, BudgetCategory> = {
  AI_PROCESSING: "AI",
  MARKETING: "GROWTH",
  HOSTING: "CONTINGENCY",
  OTHER: "CONTINGENCY",
};

export const INITIAL_BUDGETS: Record<BudgetCategory, Paise> = {
  AI: INITIAL_ALLOCATION.AI,
  GROWTH: INITIAL_ALLOCATION.GROWTH,
  CONTINGENCY: INITIAL_ALLOCATION.CONTINGENCY,
};

/** Capital milestones (paise) from the project charter. */
export const MILESTONES: readonly Paise[] = [
  rupees(1_000), rupees(2_500), rupees(5_000), rupees(10_000),
  rupees(25_000), rupees(50_000), rupees(100_000),
];

export function milestoneProgress(capital: Paise) {
  const reached = MILESTONES.filter((m) => capital >= m);
  const next = MILESTONES.find((m) => capital < m) ?? null;
  const prev = reached.length ? reached[reached.length - 1]! : 0;
  const pctToNextBp = next === null ? 10_000 : Math.max(0, Math.floor(((capital - prev) * 10_000) / (next - prev)));
  return { reached, next, pctToNextBp: Math.min(10_000, pctToNextBp) };
}
