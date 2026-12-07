import Link from "next/link";
import { STARTER_PRODUCTS } from "@/lib/catalog";
import { formatINR } from "@/lib/money";

export default function Home() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <header className="flex items-center justify-between">
        <span className="text-xl font-semibold">PENNY AI</span>
        <nav className="flex gap-4 text-sm"><Link href="/products">Products</Link><Link href="/experiment">The experiment</Link></nav>
      </header>
      <section className="py-14">
        <h1 className="text-4xl font-bold tracking-tight">Ready-to-use marketing kits for small businesses</h1>
        <p className="mt-4 max-w-2xl text-lg text-stone-600">Captions, WhatsApp messages and content calendars tailored to your salon, café, gym or boutique — structured, editable, and priced from {formatINR(STARTER_PRODUCTS[0]!.pricePaise)}.</p>
        <p className="mt-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          Pre-launch: checkout is disabled. This site is an AI-operated business experiment supervised by a human founder; no payments are being taken.
        </p>
      </section>
      <section className="grid gap-4 sm:grid-cols-3">
        {STARTER_PRODUCTS.map((p) => (
          <article key={p.slug} className="rounded-xl border bg-white p-5 shadow-sm">
            <h2 className="font-semibold">{p.name}</h2>
            <p className="mt-1 text-sm text-stone-600">{p.summary}</p>
            <p className="mt-3 text-2xl font-bold">{formatINR(p.pricePaise)}</p>
            <ul className="mt-3 list-disc pl-5 text-sm text-stone-700">{p.includes.map((i) => <li key={i}>{i}</li>)}</ul>
          </article>
        ))}
      </section>
    </main>
  );
}
