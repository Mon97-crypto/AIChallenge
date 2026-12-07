import { describe, expect, it } from "vitest";
import { Treasury } from "@/lib/treasury/controller";
import { ForbiddenActor, TreasuryDenied, type Actor } from "@/lib/treasury/types";
import { DEFAULT_POLICY, dailyCapForCapital, milestoneProgress } from "@/lib/treasury/policy";
import { formatINR, rupees } from "@/lib/money";

const founder: Actor = { kind: "FOUNDER", userId: "f1" };
const ai: Actor = { kind: "AI", module: "growth" };
const FIXED = new Date("2026-12-07T06:00:00Z");

async function fresh(opts: { policy?: Partial<typeof DEFAULT_POLICY>; clock?: () => Date } = {}) {
  const t = new Treasury("SIMULATION", opts.clock ?? (() => FIXED), { ...DEFAULT_POLICY, ...opts.policy });
  await t.recordFounderContribution(founder);
  return t;
}
const req = (n: number, over: Partial<Parameters<Treasury["reserve"]>[0]> = {}) => ({
  idempotencyKey: `k${n}`, spendCategory: "AI_PROCESSING" as const, provider: "gemini", maxCostPaise: 10, actor: ai, ...over,
});
const denied = async (p: Promise<unknown>, reason: string) => {
  await expect(p).rejects.toBeInstanceOf(TreasuryDenied);
  await expect(p).rejects.toMatchObject({ reason });
};

describe("initial capital", () => {
  it("equals exactly ₹1,000 and splits 40/30/20/10", async () => {
    const t = await fresh();
    const s = t.snapshot();
    expect(s.settledCash).toBe(100_000);
    expect(formatINR(s.settledCash)).toBe("₹1,000.00");
    expect(s.protectedReserve + 30_000 + 20_000 + 10_000).toBe(100_000);
    expect(s.spendableCapital).toBe(50_000); // 100k - 40k reserve - 10k buffer
    expect(t.trialBalanceOk()).toBe(true);
  });
  it("prevents duplicate founder contribution", async () => {
    const t = await fresh();
    await t.recordFounderContribution(founder);
    await t.recordFounderContribution(founder);
    expect(t.snapshot().settledCash).toBe(100_000);
    expect(t.transactions().filter((x) => x.kind === "FOUNDER_CONTRIBUTION")).toHaveLength(1);
  });
  it("only the founder can contribute", async () => {
    const t = new Treasury("SIMULATION");
    await expect(t.recordFounderContribution(ai)).rejects.toBeInstanceOf(ForbiddenActor);
  });
});

describe("revenue & settlement", () => {
  it("duplicate payment webhook does not duplicate revenue", async () => {
    const t = await fresh();
    await t.recordPaymentCaptured({ paymentId: "pay_1", amount: 2_900 });
    await t.recordPaymentCaptured({ paymentId: "pay_1", amount: 2_900 });
    expect(t.snapshot().lifetimeRevenue).toBe(2_900);
    expect(t.snapshot().pendingSettlements).toBe(2_900);
  });
  it("pending settlements are not spendable; settlement moves net cash only", async () => {
    const t = await fresh();
    const before = t.snapshot().spendableCapital;
    await t.recordPaymentCaptured({ paymentId: "pay_1", amount: 2_900 });
    expect(t.snapshot().spendableCapital).toBe(before);
    expect(t.snapshot().settledCash).toBe(100_000);
    await t.recordSettlement({ settlementId: "s1", gross: 2_900, fee: 58, feeTax: 10 });
    const s = t.snapshot();
    expect(s.settledCash).toBe(100_000 + 2_832);
    expect(s.pendingSettlements).toBe(0);
    expect(s.totalExpenses).toBe(68);
    expect(s.netRetainedEarnings).toBe(2_832);
    expect(t.trialBalanceOk()).toBe(true);
  });
  it("cannot settle more than is pending", async () => {
    const t = await fresh();
    await expect(t.recordSettlement({ settlementId: "x", gross: 100, fee: 0, feeTax: 0 })).rejects.toThrow();
    expect(t.systemAlerts().some((a) => a.code === "SETTLEMENT_EXCEEDS_PENDING")).toBe(true);
  });
});

describe("spend authorisation", () => {
  it("two simultaneous requests cannot overspend", async () => {
    const t = await fresh({ policy: { maxConcurrentReservations: 10, maxCostPerRequest: 150, dailyCategoryLimit: { AI_PROCESSING: 10_000 }, weeklyCategoryLimit: { AI_PROCESSING: 10_000 }, providerDailyLimit: { gemini: 10_000 } } });
    // capital 100_000 => daily cap 500. Two 300p requests: only one fits.
    const results = await Promise.allSettled([
      t.reserve(req(1, { maxCostPaise: 150 })), t.reserve(req(2, { maxCostPaise: 150 })),
      t.reserve(req(3, { maxCostPaise: 150 })), t.reserve(req(4, { maxCostPaise: 150 })),
    ]);
    const ok = results.filter((r) => r.status === "fulfilled").length;
    expect(ok).toBe(3); // 3*150=450 <= 500; the 4th would reach 600
    const rej = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[];
    expect(rej).toHaveLength(1);
    expect(rej[0]!.reason.reason).toBe("DAILY_BUDGET_EXCEEDED");
    expect(t.snapshot().reservedForActiveJobs).toBe(450);
  });
  it("is idempotent per key", async () => {
    const t = await fresh();
    const a = await t.reserve(req(1));
    const b = await t.reserve(req(1));
    expect(b.id).toBe(a.id);
    expect(t.snapshot().reservedForActiveJobs).toBe(10);
  });
  it("rejects requests that exceed the daily budget", async () => {
    const t = await fresh({ policy: { maxCostPerRequest: 400, dailyCategoryLimit: { AI_PROCESSING: 10_000 }, weeklyCategoryLimit: { AI_PROCESSING: 10_000 }, providerDailyLimit: { gemini: 10_000 } } });
    await t.reserve(req(1, { maxCostPaise: 300 }));
    await denied(t.reserve(req(2, { maxCostPaise: 300 })), "DAILY_BUDGET_EXCEEDED"); // cap 500p at ₹1,000
  });
  it("rejects unbounded / invalid / oversized costs and unknown providers", async () => {
    const t = await fresh();
    await denied(t.reserve(req(1, { maxCostPaise: 0 })), "COST_NOT_BOUNDED");
    await denied(t.reserve(req(2, { maxCostPaise: 1.5 })), "COST_NOT_BOUNDED");
    await denied(t.reserve(req(3, { maxCostPaise: Number.POSITIVE_INFINITY })), "COST_NOT_BOUNDED");
    await denied(t.reserve(req(4, { maxCostPaise: 51 })), "PER_REQUEST_LIMIT");
    await denied(t.reserve(req(5, { provider: "rogue-llm" })), "PROVIDER_LIMIT");
  });
  it("protected reserve cannot fund discretionary marketing", async () => {
    const t = await fresh({ policy: { dailyCategoryLimit: { MARKETING: 1_000 }, weeklyCategoryLimit: { MARKETING: 1_000 }, providerDailyLimit: { gemini: 1_000 } } });
    // Owe 50,000 in refunds: cash 100k - reserve 40k - buffer 10k - refunds 50k = 0 spendable
    await t.recordPaymentCaptured({ paymentId: "p", amount: 50_000 });
    await t.recordRefundObligation({ refundId: "r", amount: 50_000 });
    expect(t.snapshot().spendableCapital).toBe(0);
    await denied(t.reserve(req(1, { spendCategory: "MARKETING" })), "ZERO_SPENDABLE");
  });
  it("marketing is blocked by default policy (no paid acquisition before validation)", async () => {
    const t = await fresh();
    await denied(t.reserve(req(1, { spendCategory: "MARKETING" })), "DAILY_CATEGORY_LIMIT");
  });
  it("failed jobs release reservations; partial cost is reconciled", async () => {
    const t = await fresh();
    const a = await t.reserve(req(1, { maxCostPaise: 40 }));
    const b = await t.reserve(req(2, { maxCostPaise: 40 }));
    await t.release(a.id);
    await t.settle(b.id, 15);
    const s = t.snapshot();
    expect(s.reservedForActiveJobs).toBe(0);
    expect(s.settledCash).toBe(100_000 - 15);
    expect(s.totalExpenses).toBe(15);
    expect(t.reservationList().find((r) => r.id === a.id)!.status).toBe("RELEASED");
    await t.settle(b.id, 15); // idempotent
    expect(t.snapshot().totalExpenses).toBe(15);
    expect(t.trialBalanceOk()).toBe(true);
  });
  it("overrun raises a CRITICAL alert but is still recorded truthfully", async () => {
    const t = await fresh();
    const a = await t.reserve(req(1, { maxCostPaise: 10 }));
    await t.settle(a.id, 12);
    expect(t.systemAlerts().some((x) => x.code === "COST_OVERRUN" && x.severity === "CRITICAL")).toBe(true);
    expect(t.snapshot().totalExpenses).toBe(12);
  });
  it("expired reservations free their funds", async () => {
    let now = FIXED;
    const t = await fresh({ clock: () => now });
    await t.reserve(req(1));
    now = new Date(FIXED.getTime() + 10 * 60_000);
    expect(await t.expireReservations()).toBe(1);
    expect(t.snapshot().reservedForActiveJobs).toBe(0);
  });
  it("limits concurrent jobs", async () => {
    const t = await fresh();
    for (let i = 1; i <= 3; i++) await t.reserve(req(i, { maxCostPaise: 1 }));
    await denied(t.reserve(req(4, { maxCostPaise: 1 })), "CONCURRENCY_LIMIT");
  });
  it("daily cap resets on the next IST day", async () => {
    let now = new Date("2026-12-07T10:00:00Z");
    const t = await fresh({ clock: () => now, policy: { maxCostPerRequest: 500, dailyCategoryLimit: { AI_PROCESSING: 500 }, weeklyCategoryLimit: { AI_PROCESSING: 5_000 }, providerDailyLimit: { gemini: 500 } } });
    const r = await t.reserve(req(1, { maxCostPaise: 100 }));
    await t.settle(r.id, 100);
    // capital is now 99,900 => ₹2/day tier (200p)
    expect(t.snapshot().dailyCap).toBe(200);
    now = new Date("2026-12-08T10:00:00Z");
    await expect(t.reserve(req(2, { maxCostPaise: 150 }))).resolves.toBeTruthy();
  });
});

describe("daily cap tiers & milestones", () => {
  it.each([
    [rupees(499), 0], [rupees(500), rupees(2)], [rupees(1_000), rupees(5)], [rupees(2_500), rupees(15)],
    [rupees(5_000), rupees(30)], [rupees(10_000), rupees(75)], [rupees(25_000), rupees(150)], [rupees(50_000), rupees(300)],
  ])("capital %i => cap %i", (cap, expected) => expect(dailyCapForCapital(cap)).toBe(expected));
  it("capital below ₹500 means zero discretionary spending", async () => {
    const t = new Treasury("SIMULATION", () => FIXED);
    await t.recordFounderContribution(founder, 49_900);
    await denied(t.reserve(req(1)), "ZERO_SPENDABLE");
  });
  it("milestone calculation", () => {
    expect(milestoneProgress(rupees(1_000)).reached).toEqual([rupees(1_000)]);
    expect(milestoneProgress(rupees(1_000)).next).toBe(rupees(2_500));
    expect(milestoneProgress(rupees(1_750)).pctToNextBp).toBe(5_000);
    expect(milestoneProgress(rupees(100_000)).next).toBeNull();
  });
});

describe("operating modes, shutdown, depletion", () => {
  it("AI cannot change mode, policy, budgets or shutdown", async () => {
    const t = await fresh();
    await expect(t.setMode(ai, "LIVE", "x")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.setPolicy(ai, { maxCostPerRequest: 1_000_000 })).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.setBudget(ai, "AI", 9_999_999)).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.engageShutdown(ai, "x")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.recordFounderWithdrawal(ai, { withdrawalId: "w", amount: 1 })).rejects.toBeInstanceOf(ForbiddenActor);
    expect(t.currentMode()).toBe("SIMULATION");
  });
  it("shutdown cannot be reversed by the AI or the system", async () => {
    const t = await fresh();
    await t.engageShutdown(founder, "test");
    expect(t.currentMode()).toBe("WIND_DOWN");
    await expect(t.setMode(ai, "SIMULATION", "resume")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.setMode({ kind: "SYSTEM", component: "cron" }, "SIMULATION", "resume")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.releaseShutdown(ai, "x")).rejects.toBeInstanceOf(ForbiddenActor);
    expect(t.isShutdownLatched()).toBe(true);
    await denied(t.reserve(req(1)), "MODE_NOT_PERMITTED");
    expect(t.canStartCheckout()).toBe(false);
  });
  it("PAUSED blocks discretionary spend; existing customers keep access in every mode", async () => {
    const t = await fresh();
    await t.setMode(founder, "PAUSED", "review");
    await denied(t.reserve(req(1)), "MODE_NOT_PERMITTED");
    expect(t.canServeExistingCustomers()).toBe(true);
    await t.setMode(founder, "WIND_DOWN", "end");
    expect(t.canServeExistingCustomers()).toBe(true);
    expect(t.canStartCheckout()).toBe(false);
  });
  it("fulfilment obligations still run in PAUSED, but never touch the protected reserve", async () => {
    const t = await fresh();
    await t.setMode(founder, "PAUSED", "review");
    const r = await t.reserve({ ...req(1), actor: { kind: "SYSTEM", component: "fulfilment" }, kind: "OBLIGATION" });
    expect(r.status).toBe("ACTIVE");
    // drain cash down to the protected reserve with a founder withdrawal attempt beyond free funds
    await expect(t.recordFounderWithdrawal(founder, { withdrawalId: "w", amount: 100_000 })).rejects.toBeInstanceOf(TreasuryDenied);
  });
  it("AI cannot claim obligation priority", async () => {
    const t = await fresh();
    await denied(t.reserve({ ...req(1), kind: "OBLIGATION" }), "ACTION_NOT_PERMITTED");
  });
  it("system may tighten but not loosen mode", async () => {
    const t = await fresh();
    const sys: Actor = { kind: "SYSTEM", component: "watchdog" };
    await t.setMode(sys, "PAUSED", "alert");
    await expect(t.setMode(sys, "LIVE", "x")).rejects.toBeInstanceOf(ForbiddenActor);
  });
  it("insufficient funds trigger WIND_DOWN and disable checkout", async () => {
    const t = await fresh();
    await t.recordPaymentCaptured({ paymentId: "p", amount: 100_000 });
    await t.recordRefundObligation({ refundId: "r", amount: 100_000 + 60_000 - 100_000 });
    // obligations (60k) + reserve (40k) consume all cash => cannot fulfil safely
    expect(t.canStartCheckout()).toBe(false);
    expect(await t.evaluateDepletion()).toBe("WIND_DOWN");
    expect(t.systemAlerts().some((a) => a.code === "AUTO_WIND_DOWN")).toBe(true);
    expect(t.canServeExistingCustomers()).toBe(true);
    expect(t.auditTrail().length).toBeGreaterThan(0);
  });
  it("zero spendable capital stops paid operations with an alert", async () => {
    const t = new Treasury("SIMULATION", () => FIXED);
    await t.recordFounderContribution(founder, 50_000); // = reserve+buffer => spendable 0
    await denied(t.reserve(req(1)), "ZERO_SPENDABLE");
    await t.evaluateDepletion();
    expect(t.systemAlerts().some((a) => a.code === "DISCRETIONARY_EXHAUSTED")).toBe(true);
  });
  it("a SANDBOX-mode treasury never spends from a SIMULATION mode flag", async () => {
    const t = new Treasury("LIVE", () => FIXED);
    await t.recordFounderContribution(founder);
    await t.setMode(founder, "SIMULATION", "x");
    await denied(t.reserve(req(1)), "MODE_NOT_PERMITTED");
  });
});

describe("zero-capital shutdown", () => {
  it("latches WIND_DOWN when settled cash reaches ₹0; only the founder can release; customers keep access", async () => {
    const t = await fresh({ policy: { protectedReserve: 0, minOperatingBuffer: 0, maxCostPerRequest: 100_000 } });
    // an obligation (e.g. refund payout) drains the last rupee
    await t.recordPaymentCaptured({ paymentId: "p", amount: 100_000 });
    await t.recordRefundObligation({ refundId: "r", amount: 100_000 });
    await t.recordRefundPaid({ refundId: "r", amount: 100_000 });
    expect(t.snapshot().settledCash).toBe(0);
    expect(t.currentMode()).toBe("WIND_DOWN");
    expect(t.isShutdownLatched()).toBe(true);
    expect(t.canStartCheckout()).toBe(false);
    expect(t.canServeExistingCustomers()).toBe(true);
    expect(t.systemAlerts().some((a) => a.code === "ZERO_CAPITAL_SHUTDOWN")).toBe(true);
    await expect(t.setMode({ kind: "AI", module: "x" }, "LIVE", "restart")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.setMode({ kind: "SYSTEM", component: "cron" }, "LIVE", "restart")).rejects.toBeInstanceOf(ForbiddenActor);
    await expect(t.reserve(req(1))).rejects.toBeInstanceOf(TreasuryDenied);
  });
  it("does not trigger while cash remains positive", async () => {
    const t = await fresh();
    const r = await t.reserve(req(1)); await t.settle(r.id, 10);
    expect(t.isShutdownLatched()).toBe(false);
  });
});

describe("reconciliation & audit", () => {
  it("negative ledger discrepancy triggers a CRITICAL alert", async () => {
    const t = await fresh();
    const r = await t.reconcileBank(founder, 99_000, "bank statement");
    expect(r.discrepancy).toBe(-1_000);
    expect(t.systemAlerts().some((a) => a.code === "NEGATIVE_LEDGER_DISCREPANCY" && a.severity === "CRITICAL")).toBe(true);
  });
  it("exact match raises no alert; only founders reconcile", async () => {
    const t = await fresh();
    expect((await t.reconcileBank(founder, 100_000, "ok")).discrepancy).toBe(0);
    expect(t.systemAlerts()).toHaveLength(0);
    await expect(t.reconcileBank(ai, 1, "x")).rejects.toBeInstanceOf(ForbiddenActor);
  });
  it("ledger transactions and audit records are immutable", async () => {
    const t = await fresh();
    const tx = t.transactions()[0]!;
    expect(() => { (tx as { memo: string }).memo = "tampered"; }).toThrow();
    expect(() => { (t.auditTrail()[0] as { action: string }).action = "x"; }).toThrow();
  });
  it("money helpers use integer paise with Indian grouping", () => {
    expect(formatINR(12_345_678)).toBe("₹1,23,456.78");
    expect(() => rupees(0.001)).toThrow();
  });
});
