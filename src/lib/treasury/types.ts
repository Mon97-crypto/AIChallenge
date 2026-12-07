import type { Paise } from "../money";

/** Which books a transaction belongs to. Simulation and live money NEVER mix. */
export type Ledger = "SIMULATION" | "SANDBOX" | "LIVE";
export type OperatingMode = "SIMULATION" | "SANDBOX" | "LIVE" | "PAUSED" | "WIND_DOWN";

export type AccountCode =
  | "BANK_SETTLED"            // asset: reconciled cash
  | "GATEWAY_PENDING"         // asset: captured, unsettled (NOT spendable)
  | "FOUNDER_CAPITAL"         // equity
  | "FOUNDER_WITHDRAWALS"     // contra-equity
  | "REVENUE_SALES"           // revenue
  | "EXP_AI"                  // expenses
  | "EXP_HOSTING"
  | "EXP_MARKETING"
  | "EXP_GATEWAY_FEES"
  | "EXP_GATEWAY_FEE_TAX"
  | "EXP_OTHER"
  | "LIAB_REFUNDS"            // liabilities
  | "LIAB_TAX";

export const ACCOUNT_TYPE: Record<AccountCode, "ASSET" | "EQUITY" | "REVENUE" | "EXPENSE" | "LIABILITY"> = {
  BANK_SETTLED: "ASSET",
  GATEWAY_PENDING: "ASSET",
  FOUNDER_CAPITAL: "EQUITY",
  FOUNDER_WITHDRAWALS: "EQUITY",
  REVENUE_SALES: "REVENUE",
  EXP_AI: "EXPENSE",
  EXP_HOSTING: "EXPENSE",
  EXP_MARKETING: "EXPENSE",
  EXP_GATEWAY_FEES: "EXPENSE",
  EXP_GATEWAY_FEE_TAX: "EXPENSE",
  EXP_OTHER: "EXPENSE",
  LIAB_REFUNDS: "LIABILITY",
  LIAB_TAX: "LIABILITY",
};

export interface LedgerEntry {
  readonly account: AccountCode;
  readonly debit: Paise;
  readonly credit: Paise;
}

export interface LedgerTransaction {
  readonly id: string;
  readonly ledger: Ledger;
  readonly kind: string;
  readonly idempotencyKey: string;
  readonly memo: string;
  readonly entries: readonly LedgerEntry[];
  readonly createdAt: Date;
  readonly actor: string;
}

export type BudgetCategory = "AI" | "GROWTH" | "CONTINGENCY";
/** What kind of spend a reservation is for. */
export type SpendCategory = "AI_PROCESSING" | "MARKETING" | "HOSTING" | "OTHER";

export type Actor =
  | { kind: "FOUNDER"; userId: string }
  | { kind: "SYSTEM"; component: string }
  | { kind: "AI"; module: string };

export type ReservationStatus = "ACTIVE" | "SETTLED" | "RELEASED" | "EXPIRED";

export interface Reservation {
  id: string;
  ledger: Ledger;
  idempotencyKey: string;
  spendCategory: SpendCategory;
  budget: BudgetCategory;
  provider: string;
  kind: "DISCRETIONARY" | "OBLIGATION";
  maxCostPaise: Paise;
  actualCostPaise: Paise | null;
  status: ReservationStatus;
  dayKey: string;
  weekKey: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface SystemAlert {
  severity: "INFO" | "WARNING" | "CRITICAL";
  code: string;
  message: string;
  at: Date;
}

export type Denial =
  | "MODE_NOT_PERMITTED"
  | "ACTION_NOT_PERMITTED"
  | "COST_NOT_BOUNDED"
  | "PER_REQUEST_LIMIT"
  | "INSUFFICIENT_SPENDABLE_CAPITAL"
  | "DAILY_BUDGET_EXCEEDED"
  | "WEEKLY_CATEGORY_LIMIT"
  | "DAILY_CATEGORY_LIMIT"
  | "CATEGORY_BUDGET_EXHAUSTED"
  | "PROVIDER_LIMIT"
  | "DAILY_REQUEST_LIMIT"
  | "CONCURRENCY_LIMIT"
  | "ZERO_SPENDABLE";

export class TreasuryDenied extends Error {
  constructor(public readonly reason: Denial, message: string) {
    super(`${reason}: ${message}`);
    this.name = "TreasuryDenied";
  }
}
export class ForbiddenActor extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = "ForbiddenActor";
  }
}
