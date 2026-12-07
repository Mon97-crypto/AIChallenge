import { founderAccess } from "@/lib/auth";

const NAV = ["Overview", "Treasury", "Revenue", "Orders", "Products", "AI decisions", "Experiments", "Marketing", "Customers", "Approvals", "System health", "Settings", "Shutdown controls"];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const access = await founderAccess();
  if (!access.allowed) {
    return <main className="min-h-screen bg-[#080D17] p-10 text-[#F2F6FF]"><h1 className="text-xl font-semibold">Restricted</h1><p className="mt-2 text-[#8494AD]">{access.reason}</p></main>;
  }
  return (
    <div className="flex min-h-screen bg-[#080D17] text-[#F2F6FF]">
      <aside className="hidden w-56 shrink-0 bg-[#111A29] p-4 md:block">
        <p className="mb-4 text-sm font-semibold tracking-widest text-[#9277EF]">GENESIS</p>
        <nav aria-label="Admin" className="space-y-1 text-sm text-[#8494AD]">{NAV.map((n) => <div key={n} className="rounded px-2 py-1 hover:bg-[#192437]">{n}</div>)}</nav>
      </aside>
      <div className="flex-1 p-6">{children}</div>
    </div>
  );
}
