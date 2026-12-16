import { CustomerTabs } from "@/features/customers/customer-tabs";
import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { Gift } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { PageHeader } from "@/components/ui/page";
import { adjustPoints, saveLoyaltySettings } from "@/features/customers/loyalty-actions";

type Customer = { id: string; full_name: string; phone: string | null; email: string | null; orders: number; spend_minor: number | string; last_at: string | null; points: number; segment: string };
type Data = { loyalty: { enabled: boolean; points_per_hundred_pkr: number } | null; customers: Customer[] };
const SEGMENTS = [["", "All customers"], ["new", "New (30 days)"], ["repeat", "Repeat (3+ orders)"], ["lapsed", "Lapsed (90+ days)"], ["prospect", "Never purchased"]] as const;

export default async function LoyaltyPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace("sales.read");
  const { client, organizationId } = ws;
  const f = singleValueParams(await searchParams);
  const segment = SEGMENTS.some(([v]) => v === f.segment) ? f.segment ?? "" : "";
  const search = (f.q ?? "").slice(0, 80);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const { data, error } = await client.rpc("customer_directory", { p_organization_id: organizationId, p_search: search || null, p_segment: segment || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE });
  if (error) throw new Error("Unable to load customers");
  const { loyalty, customers } = data as Data;
  const { items, hasNextPage } = getPageWindow(customers);
  const canAdjust = ws.can("sales.refund");
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), q: search, segment })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/customers">← CUSTOMERS</Link>
    <PageHeader icon={Gift} title="Customers & loyalty" description="Customer segments, spend history and loyalty points earned from completed sales." />
    <CustomerTabs selected="/workspace/customers/loyalty" />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="setup-card"><h2>Loyalty programme</h2>
      <p className="muted">Customers earn points on completed sales that are linked to them, and lose points proportionally when a sale is refunded. Customers can redeem points at checkout at PKR 1 per point.</p>
      {ws.can("settings.write") ? <form action={saveLoyaltySettings} className="search-bar">
        <label className="checkbox"><input type="checkbox" name="enabled" defaultChecked={loyalty?.enabled ?? false} /> Programme enabled</label>
        <label>Points per PKR 100 spent<input name="rate" type="number" min={0} max={1000} step={1} defaultValue={loyalty?.points_per_hundred_pkr ?? 1} /></label>
        <button className="button">Save</button></form>
        : <p>{loyalty?.enabled ? `Active: ${loyalty.points_per_hundred_pkr} point(s) per PKR 100.` : "Not enabled."}</p>}
    </section>
    <form className="search-bar">
      <label>Segment<select name="segment" defaultValue={segment}>{SEGMENTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label>Search<input name="q" defaultValue={search} placeholder="Name or phone" maxLength={80} /></label><button className="button">Filter</button>
    </form>
    <div className="table-wrap"><table><thead><tr><th>Customer</th><th>Segment</th><th>Orders</th><th>Spend</th><th>Last purchase</th><th>Points</th>{canAdjust && <th>Adjust</th>}</tr></thead><tbody>
      {items.map(c => <tr key={c.id}><td>{c.full_name}<br /><small className="muted">{[c.phone, c.email].filter(Boolean).join(" · ") || "-"}</small></td>
        <td>{c.segment}</td><td>{c.orders}</td><td>{formatMoney(BigInt(c.spend_minor))}</td>
        <td>{c.last_at ? new Date(c.last_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" }) : "-"}</td><td>{c.points}</td>
        {canAdjust && <td><form action={adjustPoints} className="header-actions"><input type="hidden" name="customerId" value={c.id} />
          <input name="points" type="number" step={1} required aria-label="Points (negative to deduct)" placeholder="+/- pts" /><input name="reason" required minLength={3} maxLength={200} placeholder="Reason" aria-label="Reason" /><button className="button secondary">Apply</button></form></td>}</tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No customers match these filters.</p>}</div>
    <nav className="pagination" aria-label="Customer pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
  </main>;
}
