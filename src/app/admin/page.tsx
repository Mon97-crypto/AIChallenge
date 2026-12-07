import { simulatedTreasury } from "@/lib/demo";
import { formatINR, rupees } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function AdminOverview() {
  const t = await simulatedTreasury();
  const s = t.snapshot();
  const cards: [string, string, string?][] = [
    ["Initial capital", formatINR(s.initialCapital)],
    ["Settled cash", formatINR(s.settledCash), "text-[#49D9A0]"],
    ["Spendable capital", formatINR(s.spendableCapital), "text-[#49D9A0]"],
    ["Protected reserve", formatINR(s.protectedReserve)],
    ["Pending settlements", formatINR(s.pendingSettlements), "text-[#E8BA63]"],
    ["Lifetime revenue", formatINR(s.lifetimeRevenue)],
    ["Total expenses", formatINR(s.totalExpenses)],
    ["Net retained earnings", formatINR(s.netRetainedEarnings)],
    ["Daily discretionary cap", formatINR(s.dailyCap)],
    ["Operating mode", t.currentMode()],
  ];
  const next = s.milestones.next;
  return (
    <main>
      <h1 className="text-2xl font-semibold">Overview</h1>
      <p className="mt-2 inline-block rounded bg-[#192437] px-2 py-1 text-xs text-[#9277EF]">SIMULATION LEDGER — not real money</p>
      <section className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map(([k, v, c]) => (
          <div key={k} className="rounded-lg bg-[#111A29] p-4"><p className="text-xs uppercase tracking-wide text-[#8494AD]">{k}</p><p className={`mt-1 text-2xl font-semibold ${c ?? ""}`}>{v}</p></div>
        ))}
      </section>
      <section className="mt-6 rounded-lg bg-[#111A29] p-4">
        <p className="text-xs uppercase tracking-wide text-[#8494AD]">Capital milestone</p>
        <p className="mt-1">{next === null ? "All milestones reached" : `${formatINR(s.settledCash)} → ${formatINR(next)} (${(s.milestones.pctToNextBp / 100).toFixed(0)}% of the way from the previous milestone)`}</p>
        <p className="mt-2 text-xs text-[#8494AD]">Aspirational targets, not forecasts. Next target {formatINR(next ?? rupees(100_000))}.</p>
      </section>
    </main>
  );
}
