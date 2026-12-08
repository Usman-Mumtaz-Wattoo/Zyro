import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { History } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { getPageRange, getPageWindow } from "@/lib/page-window";
import { pakistanDayAfterStart, pakistanDayStart, parseSaleDateRange } from "@/features/sales/date-filters";
import { PageHeader } from "@/components/ui/page";

export default async function StockMovements({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  if (!ws.can(["inventory.write", "reports.read"])) return <main className="workspace workspace-panel"><p role="alert" className="error">You do not have access to stock history.</p></main>;
  const { client, organizationId } = ws;
  const f = singleValueParams(await searchParams);
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const dir = f.dir === "in" || f.dir === "out" ? f.dir : "";
  const reason = (f.q ?? "").replace(/[%,()]/g, " ").trim().slice(0, 60);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(f.from, f.to);
  const okRange = !invalidDate && !invalidOrder;
  let query = client.from("inventory_movements").select("id,branch_id,product_id,quantity_delta,quantity_after,reason,created_at").eq("organization_id", organizationId)
    .order("created_at", { ascending: false }).order("id").range(...getPageRange(page));
  if (branch) query = query.eq("branch_id", branch);
  if (reason) query = query.ilike("reason", `%${reason}%`);
  if (dir === "in") query = query.gt("quantity_delta", 0);
  if (dir === "out") query = query.lt("quantity_delta", 0);
  if (from) query = query.gte("created_at", pakistanDayStart(from));
  if (to) query = query.lt("created_at", pakistanDayAfterStart(to));
  const { data, error } = okRange ? await query : { data: null, error: null };
  if (error) throw new Error("Unable to load stock movements");
  const { items, hasNextPage } = getPageWindow(data ?? []);
  const ids = [...new Set(items.map(m => m.product_id))];
  const { data: products } = ids.length ? await client.from("products").select("id,name,sku").eq("organization_id", organizationId).in("id", ids) : { data: [] };
  const product = new Map((products ?? []).map(p => [p.id, p]));
  const branchName = new Map(branches.map(b => [b.id, b.name]));
  const link = (target: number) => `?${new URLSearchParams({ page: String(target), branch, q: reason, from, to, dir })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/inventory">← INVENTORY CONTROL</Link>
    <PageHeader icon={History} title="Stock movements" description="Every stock change with its quantity, reason and result. Entries are permanent and cannot be edited." />
    <form className="search-bar">
      <label>Branch<select name="branch" defaultValue={branch}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Direction<select name="dir" defaultValue={dir}><option value="">In and out</option><option value="in">Stock in</option><option value="out">Stock out</option></select></label>
      <label>Reason contains<input name="q" defaultValue={reason} maxLength={60} placeholder="e.g. count, sale, transfer" /></label>
      <label>From<input type="date" name="from" defaultValue={from} /></label><label>To<input type="date" name="to" defaultValue={to} /></label>
      <button className="button">Filter</button>{(branch || reason || dir || f.from || f.to) && <Link href="/workspace/inventory/movements">Clear filters</Link>}
    </form>
    {(invalidDate || invalidOrder) && <p role="alert" className="error">Check the date range.</p>}
    {okRange && <>
    <div className="table-wrap"><table><thead><tr><th>Date (PKT)</th><th>Product</th><th>Branch</th><th>Change</th><th>Stock after</th><th>Reason</th></tr></thead><tbody>
      {items.map(m => { const p = product.get(m.product_id); const d = Number(m.quantity_delta); return <tr key={m.id}>
        <td>{new Date(m.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi", dateStyle: "medium", timeStyle: "short" })}</td>
        <td>{p ? `${p.name} (${p.sku})` : "Unknown product"}</td><td>{branchName.get(m.branch_id) ?? "Branch"}</td>
        <td style={{ color: d > 0 ? "var(--success)" : "var(--danger)", fontWeight: 650 }}>{d > 0 ? `+${d}` : d}</td><td>{m.quantity_after}</td><td>{m.reason}</td></tr>; })}
    </tbody></table>{!items.length && <p className="empty-state">No stock movements match these filters.</p>}</div>
    <nav className="pagination" aria-label="Movement pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
    </>}
  </main>;
}
