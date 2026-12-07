import { assertPaise, assertPositivePaise, istDayKey, istWeekKey, type Paise } from "../money";
import {
  BUDGET_FOR, DAILY_CAP_TIERS, DEFAULT_POLICY, INITIAL_BUDGETS, INITIAL_CONTRIBUTION,
  dailyCapForCapital, milestoneProgress, type SpendingPolicy,
} from "./policy";
import {
  ACCOUNT_TYPE, ForbiddenActor, TreasuryDenied,
  type AccountCode, type Actor, type BudgetCategory, type Ledger, type LedgerEntry,
  type LedgerTransaction, type OperatingMode, type Reservation, type SpendCategory, type SystemAlert,
} from "./types";

void DAILY_CAP_TIERS;

export interface AuditRecord {
  readonly seq: number;
  readonly at: Date;
  readonly actor: string;
  readonly action: string;
  readonly detail: string;
}

export interface ReserveRequest {
  idempotencyKey: string;
  spendCategory: SpendCategory;
  provider: string;
  maxCostPaise: Paise;
  kind?: "DISCRETIONARY" | "OBLIGATION";
  experimentId?: string;
  actor: Actor;
}

const ledgerForMode: Partial<Record<OperatingMode, Ledger>> = {
  SIMULATION: "SIMULATION", SANDBOX: "SANDBOX", LIVE: "LIVE",
};
const EXPENSE_FOR: Record<SpendCategory, AccountCode> = {
  AI_PROCESSING: "EXP_AI", MARKETING: "EXP_MARKETING", HOSTING: "EXP_HOSTING", OTHER: "EXP_OTHER",
};
const actorName = (a: Actor) => (a.kind === "FOUNDER" ? `founder:${a.userId}` : a.kind === "SYSTEM" ? `system:${a.component}` : `ai:${a.module}`);

/**
 * Deterministic treasury for ONE ledger (SIMULATION, SANDBOX or LIVE).
 * Language models have no handle to this class except `reserve/settle/release` via restricted tools;
 * policy, mode and ledger mutation methods require a FOUNDER (or SYSTEM, tighten-only) actor.
 * Every mutating call runs inside a single-writer critical section (the Postgres twin uses a row lock).
 */
export class Treasury {
  private txs: LedgerTransaction[] = [];
  private txByKey = new Map<string, LedgerTransaction>();
  private reservations = new Map<string, Reservation>();
  private resByKey = new Map<string, Reservation>();
  private audit: AuditRecord[] = [];
  private alerts: SystemAlert[] = [];
  private mode: OperatingMode;
  private shutdownLatched = false;
  private lock: Promise<unknown> = Promise.resolve();
  private seq = 0;
  private policy: SpendingPolicy;
  private budgets: Record<BudgetCategory, Paise> = { ...INITIAL_BUDGETS };
  private minFulfilmentCost: Paise = 50;

  constructor(
    public readonly ledger: Ledger,
    private readonly clock: () => Date = () => new Date(),
    policy: SpendingPolicy = DEFAULT_POLICY,
  ) {
    this.policy = { ...policy };
    this.mode = ledger; // mode defaults to the ledger's own mode; SIMULATION is the default ledger
  }

  // ---------- critical section ----------
  private run<T>(fn: () => T): Promise<T> {
    const next = this.lock.then(fn, fn);
    this.lock = next.catch(() => undefined);
    return next;
  }
  private log(actor: Actor | string, action: string, detail: string) {
    this.audit.push(Object.freeze({ seq: ++this.seq, at: this.clock(), actor: typeof actor === "string" ? actor : actorName(actor), action, detail }));
  }
  private alert(severity: SystemAlert["severity"], code: string, message: string) {
    this.alerts.push({ severity, code, message, at: this.clock() });
  }

  // ---------- ledger ----------
  private post(kind: string, idempotencyKey: string, memo: string, entries: LedgerEntry[], actor: string): LedgerTransaction {
    const existing = this.txByKey.get(idempotencyKey);
    if (existing) return existing; // idempotent replay: no new money
    let d = 0, c = 0;
    for (const e of entries) {
      assertPaise(e.debit, "debit"); assertPaise(e.credit, "credit");
      if (e.debit < 0 || e.credit < 0 || (e.debit > 0 && e.credit > 0)) throw new RangeError("invalid ledger entry");
      d += e.debit; c += e.credit;
    }
    if (d !== c || d === 0) throw new RangeError(`unbalanced ledger transaction (${d} != ${c})`);
    const tx: LedgerTransaction = Object.freeze({
      id: `tx_${this.txs.length + 1}`, ledger: this.ledger, kind, idempotencyKey, memo,
      entries: Object.freeze(entries.map((e) => Object.freeze({ ...e }))), createdAt: this.clock(), actor,
    });
    this.txs.push(tx);
    this.txByKey.set(idempotencyKey, tx);
    this.log(actor, `LEDGER_${kind}`, `${idempotencyKey} ${d}p`);
    this.haltIfCapitalExhausted(entries);
    return tx;
  }

  /**
   * Hard stop: if money leaves the bank and settled cash reaches ₹0 (or below), latch a permanent
   * WIND_DOWN. Only the founder can release it. Runs inside every ledger post, independent of any AI or job.
   */
  private haltIfCapitalExhausted(entries: readonly LedgerEntry[]) {
    if (this.shutdownLatched) return;
    if (!entries.some((e) => e.account === "BANK_SETTLED" && e.credit > 0)) return;
    if (this.balance("BANK_SETTLED") > 0) return;
    this.shutdownLatched = true;
    this.mode = "WIND_DOWN";
    this.alert("CRITICAL", "ZERO_CAPITAL_SHUTDOWN", "settled cash reached ₹0: business shut down (WIND_DOWN, latched)");
    this.log("system:treasury", "SHUTDOWN_ENGAGED", "settled cash reached zero");
  }

  balance(account: AccountCode): Paise {
    let debit = 0, credit = 0;
    for (const t of this.txs) for (const e of t.entries) if (e.account === account) { debit += e.debit; credit += e.credit; }
    const t = ACCOUNT_TYPE[account];
    return t === "ASSET" || t === "EXPENSE" || account === "FOUNDER_WITHDRAWALS" ? debit - credit : credit - debit;
  }

  transactions(): readonly LedgerTransaction[] { return this.txs; }
  auditTrail(): readonly AuditRecord[] { return this.audit; }
  systemAlerts(): readonly SystemAlert[] { return this.alerts; }
  reservationList(): readonly Reservation[] { return [...this.reservations.values()]; }

  /** Trial balance must always net to zero: sum(debits) === sum(credits). */
  trialBalanceOk(): boolean {
    let d = 0, c = 0;
    for (const t of this.txs) for (const e of t.entries) { d += e.debit; c += e.credit; }
    return d === c;
  }

  recordFounderContribution(actor: Actor, amount: Paise = INITIAL_CONTRIBUTION): Promise<LedgerTransaction> {
    return this.run(() => {
      this.requireFounder(actor, "record founder contribution");
      assertPositivePaise(amount);
      return this.post("FOUNDER_CONTRIBUTION", "founder-initial-contribution", "Initial founder contribution", [
        { account: "BANK_SETTLED", debit: amount, credit: 0 },
        { account: "FOUNDER_CAPITAL", debit: 0, credit: amount },
      ], actorName(actor));
    });
  }

  /** Verified-webhook payment capture. Captured != spendable: it sits in GATEWAY_PENDING. */
  recordPaymentCaptured(p: { paymentId: string; amount: Paise }): Promise<LedgerTransaction> {
    return this.run(() => {
      assertPositivePaise(p.amount);
      return this.post("PAYMENT_CAPTURED", `payment:${p.paymentId}`, `Customer payment ${p.paymentId}`, [
        { account: "GATEWAY_PENDING", debit: p.amount, credit: 0 },
        { account: "REVENUE_SALES", debit: 0, credit: p.amount },
      ], "system:webhook");
    });
  }

  /** Gateway settlement to bank, reconciled separately from capture. gross = net + fee + feeTax. */
  recordSettlement(s: { settlementId: string; gross: Paise; fee: Paise; feeTax: Paise }): Promise<LedgerTransaction> {
    return this.run(() => {
      assertPositivePaise(s.gross); assertPaise(s.fee); assertPaise(s.feeTax);
      const net = s.gross - s.fee - s.feeTax;
      if (s.fee < 0 || s.feeTax < 0 || net < 0) throw new RangeError("invalid settlement amounts");
      if (s.gross > this.balance("GATEWAY_PENDING")) {
        this.alert("CRITICAL", "SETTLEMENT_EXCEEDS_PENDING", `settlement ${s.settlementId} exceeds pending balance`);
        throw new RangeError("settlement exceeds pending gateway balance");
      }
      const entries: LedgerEntry[] = [{ account: "GATEWAY_PENDING", debit: 0, credit: s.gross }];
      if (net > 0) entries.push({ account: "BANK_SETTLED", debit: net, credit: 0 });
      if (s.fee > 0) entries.push({ account: "EXP_GATEWAY_FEES", debit: s.fee, credit: 0 });
      if (s.feeTax > 0) entries.push({ account: "EXP_GATEWAY_FEE_TAX", debit: s.feeTax, credit: 0 });
      return this.post("SETTLEMENT", `settlement:${s.settlementId}`, `Gateway settlement ${s.settlementId}`, entries, "system:reconciler");
    });
  }

  recordRefundObligation(r: { refundId: string; amount: Paise }): Promise<LedgerTransaction> {
    return this.run(() => {
      assertPositivePaise(r.amount);
      return this.post("REFUND_OBLIGATION", `refund-ob:${r.refundId}`, `Refund owed ${r.refundId}`, [
        { account: "REVENUE_SALES", debit: r.amount, credit: 0 },
        { account: "LIAB_REFUNDS", debit: 0, credit: r.amount },
      ], "system:refunds");
    });
  }

  recordRefundPaid(r: { refundId: string; amount: Paise }): Promise<LedgerTransaction> {
    return this.run(() => {
      assertPositivePaise(r.amount);
      return this.post("REFUND_PAID", `refund-paid:${r.refundId}`, `Refund paid ${r.refundId}`, [
        { account: "LIAB_REFUNDS", debit: r.amount, credit: 0 },
        { account: "BANK_SETTLED", debit: 0, credit: r.amount },
      ], "system:refunds");
    });
  }

  recordFounderWithdrawal(actor: Actor, w: { withdrawalId: string; amount: Paise }): Promise<LedgerTransaction> {
    return this.run(() => {
      this.requireFounder(actor, "withdraw funds");
      assertPositivePaise(w.amount);
      const free = this.balance("BANK_SETTLED") - this.policy.protectedReserve - this.balance("LIAB_REFUNDS") - this.balance("LIAB_TAX") - this.activeReserved();
      if (w.amount > free) throw new TreasuryDenied("INSUFFICIENT_SPENDABLE_CAPITAL", "withdrawal would breach protected reserve or obligations");
      return this.post("FOUNDER_WITHDRAWAL", `withdrawal:${w.withdrawalId}`, "Founder withdrawal", [
        { account: "FOUNDER_WITHDRAWALS", debit: w.amount, credit: 0 },
        { account: "BANK_SETTLED", debit: 0, credit: w.amount },
      ], actorName(actor));
    });
  }

  // ---------- snapshot ----------
  private activeReserved(): Paise {
    let s = 0;
    for (const r of this.reservations.values()) if (r.status === "ACTIVE") s += r.maxCostPaise;
    return s;
  }
  private spentAndReserved(filter: (r: Reservation) => boolean): Paise {
    let s = 0;
    for (const r of this.reservations.values()) {
      if (!filter(r)) continue;
      if (r.status === "ACTIVE") s += r.maxCostPaise;
      else if (r.status === "SETTLED") s += r.actualCostPaise ?? 0;
    }
    return s;
  }

  snapshot() {
    const settledCash = this.balance("BANK_SETTLED");
    const pendingSettlements = this.balance("GATEWAY_PENDING"); // NOT spendable
    const refundObligations = this.balance("LIAB_REFUNDS");
    const taxPayable = this.balance("LIAB_TAX");
    const reserved = this.activeReserved();
    const protectedReserve = this.policy.protectedReserve;
    const committed = refundObligations + taxPayable + reserved;
    const spendable = Math.max(0, settledCash - protectedReserve - this.policy.minOperatingBuffer - committed);
    const expenses = (["EXP_AI", "EXP_HOSTING", "EXP_MARKETING", "EXP_GATEWAY_FEES", "EXP_GATEWAY_FEE_TAX", "EXP_OTHER"] as AccountCode[])
      .reduce((a, c) => a + this.balance(c), 0);
    const lifetimeRevenue = this.balance("REVENUE_SALES");
    const founderCapital = this.balance("FOUNDER_CAPITAL");
    return {
      ledger: this.ledger,
      settledCash, pendingSettlements, protectedReserve, refundObligations, taxPayable,
      reservedForActiveJobs: reserved,
      spendableCapital: spendable,
      lifetimeRevenue, totalExpenses: expenses,
      netRetainedEarnings: lifetimeRevenue - expenses,
      initialCapital: founderCapital,
      retainedCapital: settledCash,
      dailyCap: dailyCapForCapital(settledCash),
      milestones: milestoneProgress(settledCash),
    };
  }

  // ---------- spend authorisation (the 12-step flow, steps 1-8) ----------
  reserve(req: ReserveRequest): Promise<Reservation> {
    return this.run(() => {
      const existing = this.resByKey.get(req.idempotencyKey);
      if (existing) return existing;
      const now = this.clock();
      const kind = req.kind ?? "DISCRETIONARY";
      const pol = this.policy;

      // 1. mode
      if (kind === "DISCRETIONARY") {
        if (ledgerForMode[this.mode] !== this.ledger || this.shutdownLatched)
          this.deny("MODE_NOT_PERMITTED", `mode ${this.mode} does not permit discretionary spend`);
      } else if (this.ledger !== "SIMULATION" && this.mode === "SIMULATION") {
        this.deny("MODE_NOT_PERMITTED", "ledger/mode mismatch");
      }
      // 2. permitted action
      if (req.actor.kind === "AI" && kind === "OBLIGATION")
        this.deny("ACTION_NOT_PERMITTED", "AI actors cannot claim obligation priority");
      if (!(req.spendCategory in BUDGET_FOR)) this.deny("ACTION_NOT_PERMITTED", "unknown spend category");
      if (!(req.provider in pol.providerDailyLimit)) this.deny("PROVIDER_LIMIT", `provider ${req.provider} is not approved`);
      // 3. bounded cost
      try { assertPositivePaise(req.maxCostPaise, "maxCostPaise"); } catch { this.deny("COST_NOT_BOUNDED", "max cost must be a positive integer paise value"); }
      if (req.maxCostPaise > pol.maxCostPerRequest) this.deny("PER_REQUEST_LIMIT", `${req.maxCostPaise}p > ${pol.maxCostPerRequest}p`);

      const snap = this.snapshot();
      const dayKey = istDayKey(now), weekKey = istWeekKey(now);
      const budget = BUDGET_FOR[req.spendCategory];

      if (kind === "OBLIGATION") {
        // may use the operating buffer, never the protected reserve or customer obligations
        const free = snap.settledCash - snap.protectedReserve - snap.refundObligations - snap.taxPayable - snap.reservedForActiveJobs;
        if (req.maxCostPaise > free) this.deny("INSUFFICIENT_SPENDABLE_CAPITAL", "cannot fund fulfilment without touching protected reserve");
      } else {
        // 4. spendable capital
        if (snap.spendableCapital <= 0) this.deny("ZERO_SPENDABLE", "no spendable capital");
        if (req.maxCostPaise > snap.spendableCapital) this.deny("INSUFFICIENT_SPENDABLE_CAPITAL", `${req.maxCostPaise}p > ${snap.spendableCapital}p`);
        // 5. daily + category budgets
        const sameDay = (r: Reservation) => r.ledger === this.ledger && r.kind === "DISCRETIONARY" && r.dayKey === dayKey;
        if (this.spentAndReserved(sameDay) + req.maxCostPaise > snap.dailyCap) this.deny("DAILY_BUDGET_EXCEEDED", `daily cap ${snap.dailyCap}p`);
        const dayCat = pol.dailyCategoryLimit[req.spendCategory] ?? 0;
        if (this.spentAndReserved((r) => sameDay(r) && r.spendCategory === req.spendCategory) + req.maxCostPaise > dayCat) this.deny("DAILY_CATEGORY_LIMIT", `${req.spendCategory} daily limit ${dayCat}p`);
        const weekCat = pol.weeklyCategoryLimit[req.spendCategory] ?? 0;
        if (this.spentAndReserved((r) => r.kind === "DISCRETIONARY" && r.weekKey === weekKey && r.spendCategory === req.spendCategory) + req.maxCostPaise > weekCat) this.deny("WEEKLY_CATEGORY_LIMIT", `${req.spendCategory} weekly limit ${weekCat}p`);
        const budgetUsed = this.spentAndReserved((r) => r.kind === "DISCRETIONARY" && r.budget === budget);
        if (budgetUsed + req.maxCostPaise > this.budgets[budget]) this.deny("CATEGORY_BUDGET_EXHAUSTED", `${budget} budget`);
        // 6. provider / count / concurrency limits
        const provLimit = pol.providerDailyLimit[req.provider] ?? 0;
        if (this.spentAndReserved((r) => sameDay(r) && r.provider === req.provider) + req.maxCostPaise > provLimit) this.deny("PROVIDER_LIMIT", `${req.provider} daily limit ${provLimit}p`);
        const dayCount = [...this.reservations.values()].filter(sameDay).length;
        if (dayCount >= pol.maxRequestsPerDay) this.deny("DAILY_REQUEST_LIMIT", "max requests per day reached");
        const concurrent = [...this.reservations.values()].filter((r) => r.status === "ACTIVE").length;
        if (concurrent >= pol.maxConcurrentReservations) this.deny("CONCURRENCY_LIMIT", "too many concurrent jobs");
        if (req.experimentId) {
          const used = this.spentAndReserved((r) => r.idempotencyKey.startsWith(`exp:${req.experimentId}:`));
          if (!req.idempotencyKey.startsWith(`exp:${req.experimentId}:`)) this.deny("ACTION_NOT_PERMITTED", "experiment spend must use exp:<id>: key prefix");
          if (used + req.maxCostPaise > pol.maxCostPerExperiment) this.deny("CATEGORY_BUDGET_EXHAUSTED", "experiment budget");
        }
      }

      // 7. atomic reservation (we are inside the single-writer section)
      const r: Reservation = {
        id: `res_${this.reservations.size + 1}`, ledger: this.ledger, idempotencyKey: req.idempotencyKey,
        spendCategory: req.spendCategory, budget, provider: req.provider, kind,
        maxCostPaise: req.maxCostPaise, actualCostPaise: null, status: "ACTIVE", dayKey, weekKey,
        createdAt: now, expiresAt: new Date(now.getTime() + pol.reservationTtlMs),
      };
      this.reservations.set(r.id, r);
      this.resByKey.set(r.idempotencyKey, r);
      this.log(req.actor, "RESERVE", `${r.id} ${r.spendCategory}/${r.provider} max ${r.maxCostPaise}p`);
      return r; // 8. caller treats this as the short-lived authorisation until expiresAt
    });
  }

  private deny(reason: ConstructorParameters<typeof TreasuryDenied>[0], msg: string): never {
    this.log("system:treasury", "DENIED", `${reason} ${msg}`);
    throw new TreasuryDenied(reason, msg);
  }

  /** Steps 10-12: reconcile actual cost, release the unused remainder, record. */
  settle(reservationId: string, actualCostPaise: Paise): Promise<Reservation> {
    return this.run(() => {
      const r = this.reservations.get(reservationId);
      if (!r) throw new Error("unknown reservation");
      if (r.status !== "ACTIVE") return r; // idempotent
      assertPaise(actualCostPaise, "actualCostPaise");
      if (actualCostPaise < 0) throw new RangeError("negative actual cost");
      if (actualCostPaise > r.maxCostPaise)
        this.alert("CRITICAL", "COST_OVERRUN", `${r.id} actual ${actualCostPaise}p exceeded authorised ${r.maxCostPaise}p`);
      if (actualCostPaise > 0) {
        this.post("EXPENSE", `expense:${r.id}`, `${r.spendCategory} via ${r.provider}`, [
          { account: EXPENSE_FOR[r.spendCategory], debit: actualCostPaise, credit: 0 },
          { account: "BANK_SETTLED", debit: 0, credit: actualCostPaise },
        ], "system:treasury");
      }
      r.actualCostPaise = actualCostPaise;
      r.status = actualCostPaise === 0 ? "RELEASED" : "SETTLED";
      this.log("system:treasury", "SETTLE", `${r.id} actual ${actualCostPaise}p, released ${Math.max(0, r.maxCostPaise - actualCostPaise)}p`);
      return r;
    });
  }

  /** Failed job with no cost incurred. */
  release(reservationId: string): Promise<Reservation> { return this.settle(reservationId, 0); }

  expireReservations(): Promise<number> {
    return this.run(() => {
      const now = this.clock();
      let n = 0;
      for (const r of this.reservations.values()) {
        if (r.status === "ACTIVE" && r.expiresAt <= now) { r.status = "EXPIRED"; r.actualCostPaise = 0; n++; this.log("system:treasury", "EXPIRE", r.id); }
      }
      return n;
    });
  }

  // ---------- policy & mode: founder only ----------
  private requireFounder(actor: Actor, what: string) {
    if (actor.kind !== "FOUNDER") {
      this.log(actor, "FORBIDDEN", what);
      throw new ForbiddenActor(`only the founder may ${what}`);
    }
  }

  setPolicy(actor: Actor, patch: Partial<SpendingPolicy>): Promise<void> {
    return this.run(() => {
      this.requireFounder(actor, "change spending policy");
      this.policy = { ...this.policy, ...patch };
      this.log(actor, "POLICY_CHANGED", Object.keys(patch).join(","));
    });
  }
  setBudget(actor: Actor, budget: BudgetCategory, amount: Paise): Promise<void> {
    return this.run(() => {
      this.requireFounder(actor, "change budget allocation");
      assertPaise(amount);
      this.budgets[budget] = amount;
      this.log(actor, "BUDGET_CHANGED", `${budget}=${amount}`);
    });
  }

  currentMode(): OperatingMode { return this.mode; }
  isShutdownLatched(): boolean { return this.shutdownLatched; }

  /**
   * Founder may set any mode. SYSTEM may only TIGHTEN (to PAUSED/WIND_DOWN). AI may do nothing.
   * A latched founder shutdown can only be cleared by the founder.
   */
  setMode(actor: Actor, mode: OperatingMode, reason: string): Promise<void> {
    return this.run(() => {
      if (actor.kind === "AI") { this.log(actor, "FORBIDDEN", `set mode ${mode}`); throw new ForbiddenActor("AI cannot change operating mode"); }
      if (actor.kind === "SYSTEM") {
        const tightening = (mode === "PAUSED" || mode === "WIND_DOWN") && this.mode !== "WIND_DOWN";
        if (!tightening) { this.log(actor, "FORBIDDEN", `loosen mode ${mode}`); throw new ForbiddenActor("system may only tighten operating mode"); }
      }
      this.mode = mode;
      this.log(actor, "MODE_CHANGED", `${mode}: ${reason}`);
    });
  }

  /** Permanent founder shutdown switch: WIND_DOWN + latch. Independent of any AI path. */
  engageShutdown(actor: Actor, reason: string): Promise<void> {
    return this.run(() => {
      this.requireFounder(actor, "engage shutdown");
      this.shutdownLatched = true; this.mode = "WIND_DOWN";
      this.log(actor, "SHUTDOWN_ENGAGED", reason);
    });
  }
  releaseShutdown(actor: Actor, reason: string): Promise<void> {
    return this.run(() => {
      this.requireFounder(actor, "release shutdown");
      this.shutdownLatched = false;
      this.log(actor, "SHUTDOWN_RELEASED", reason);
    });
  }

  canStartCheckout(): boolean {
    const m = this.mode;
    return !this.shutdownLatched && (m === "SIMULATION" || m === "SANDBOX" || m === "LIVE") && this.canFulfilSafely();
  }
  /** Downloads/refunds/support for existing customers stay available in EVERY mode. */
  canServeExistingCustomers(): boolean { return true; }

  private canFulfilSafely(): boolean {
    const s = this.snapshot();
    return s.settledCash - s.protectedReserve - s.refundObligations - s.taxPayable - s.reservedForActiveJobs >= this.minFulfilmentCost;
  }

  /** Capital-depletion policy: run after spends/settlements and on schedule. */
  evaluateDepletion(): Promise<OperatingMode> {
    return this.run(() => {
      const s = this.snapshot();
      if (s.spendableCapital === 0) this.alert("WARNING", "DISCRETIONARY_EXHAUSTED", "no spendable capital: paid AI, marketing and new experiments stopped");
      if (!this.canFulfilSafely() && this.mode !== "WIND_DOWN") {
        this.mode = "WIND_DOWN";
        this.alert("CRITICAL", "AUTO_WIND_DOWN", "insufficient funds to fulfil new orders safely");
        this.log("system:treasury", "MODE_CHANGED", "WIND_DOWN: insufficient funds");
      }
      return this.mode;
    });
  }

  // ---------- founder reconciliation ----------
  reconcileBank(actor: Actor, reportedSettledCash: Paise, note: string) {
    return this.run(() => {
      this.requireFounder(actor, "reconcile");
      assertPaise(reportedSettledCash);
      const ledgerCash = this.balance("BANK_SETTLED");
      const discrepancy = reportedSettledCash - ledgerCash;
      if (discrepancy < 0) this.alert("CRITICAL", "NEGATIVE_LEDGER_DISCREPANCY", `ledger shows ${-discrepancy}p more than the bank`);
      else if (discrepancy > 0) this.alert("WARNING", "POSITIVE_LEDGER_DISCREPANCY", `bank shows ${discrepancy}p more than ledger`);
      this.log(actor, "RECONCILED", `bank=${reportedSettledCash} ledger=${ledgerCash} diff=${discrepancy} ${note}`);
      return { ledgerCash, reportedSettledCash, discrepancy };
    });
  }
}
