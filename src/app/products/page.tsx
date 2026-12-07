import { STARTER_PRODUCTS } from "@/lib/catalog";
import { formatINR } from "@/lib/money";

export default function Products() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-3xl font-bold">Products</h1>
      <ul className="mt-6 divide-y rounded-xl border bg-white">
        {STARTER_PRODUCTS.map((p) => (
          <li key={p.slug} className="flex items-center justify-between p-4">
            <div><p className="font-medium">{p.name}</p><p className="text-sm text-stone-600">{p.summary}</p></div>
            <span className="font-semibold">{formatINR(p.pricePaise)}</span>
          </li>
        ))}
      </ul>
    </main>
  );
}
