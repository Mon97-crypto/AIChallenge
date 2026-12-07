import { simulatedTreasury } from "@/lib/demo";
import { formatINR } from "@/lib/money";

export const dynamic = "force-dynamic";

export default async function Experiment() {
  const s = (await simulatedTreasury()).snapshot();
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold">The experiment</h1>
      <p className="mt-3 text-stone-600">Can a supervised, AI-operated microbusiness grow ₹1,000 of founder capital through genuine sales? Results are published here as they happen — including failures. Hosting, development and the founder&apos;s time are subsidised in kind and are not yet included in the figures below.</p>
      <p className="mt-4 rounded-md border border-violet-300 bg-violet-50 p-3 text-sm text-violet-900">SIMULATION DATA — no real customers or revenue exist yet. Nothing below is a business result.</p>
      <dl className="mt-6 grid grid-cols-2 gap-4">
        {[["Seed capital", formatINR(s.initialCapital)], ["Current capital", formatINR(s.settledCash)], ["Verified revenue", formatINR(s.lifetimeRevenue)], ["Genuine orders", "0"]].map(([k, v]) => (
          <div key={k} className="rounded-xl border bg-white p-4"><dt className="text-sm text-stone-500">{k}</dt><dd className="text-2xl font-bold">{v}</dd></div>
        ))}
      </dl>
    </main>
  );
}
