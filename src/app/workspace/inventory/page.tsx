import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { Boxes } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { PageHeader, StatCard } from "@/components/ui/page";
import { startCount } from "@/features/inventory/count-actions";

type Row = { branch_id: string; branch_name: string; product_id: string; name: string; sku: string; quantity: number; low_stock_threshold: number; status: "ok" | "low" | "out"; unit_cost: number | null; value_minor: number | null };
type Overview = { costs_visible: boolean; summary: { lines: number; units: number; low: number; out: number; valuation_minor: number | null }; rows: Row[] };
const STATUS = [["", "All stock"], ["low", "Low stock"], ["out", "Out of stock"], ["ok", "Healthy"]] as const;
const LABEL = { ok: "In stock", low: "Low", out: "Out" } as const;

export default async function InventoryPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  if (!ws.can(["inventory.write", "reports.read"])) return <main className="workspace workspace-panel"><p role="alert" className="error">You do not have access to inventory control.</p></main>;
  const { client, organizationId } = ws;
  const f = singleValueParams(await searchParams);
  const countsRequest = Promise.resolve(client.from("stock_counts").select("id,name,status,created_at,branch_id").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(10));
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const status = STATUS.some(([v]) => v === f.status) ? f.status ?? "" : "";
  const search = (f.q ?? "").slice(0, 80);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const [{ data, error }, { data: counts }] = await Promise.all([
    client.rpc("inventory_overview", { p_organization_id: organizationId, p_branch_id: branch || null, p_search: search || null, p_status: status || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE }),
    countsRequest,
  ]);
  if (error) throw new Error("Unable to load inventory");
  const ov = data as Overview;
  const { items, hasNextPage } = getPageWindow(ov.rows);
  const canCount = ws.can("inventory.write");
  const branchName = new Map(branches.map(b => [b.id, b.name]));
  const link = (target: number) => `?${new URLSearchParams({ page: String(target), branch, q: search, status })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Boxes} title="Inventory control" description="Stock levels across your branches, plus physical stock counts." actions={<div className="header-actions"><Link prefetch={false} className="button secondary" href="/workspace/inventory/movements">Stock movements</Link><Link prefetch={false} className="button secondary" href="/workspace/inventory/reorder">Reorder suggestions</Link></div>} />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="metric-grid">
      <StatCard label="Stocked lines" value={ov.summary.lines} />
      <StatCard label="Units on hand" value={ov.summary.units.toLocaleString("en-PK")} />
      <StatCard label="Low stock" value={ov.summary.low} />
      <StatCard label="Out of stock" value={ov.summary.out} />
      {ov.costs_visible && ov.summary.valuation_minor !== null && <StatCard label="Stock value at cost" value={formatMoney(BigInt(ov.summary.valuation_minor))} />}
    </section>
    <form className="search-bar">
      <label>Branch<select name="branch" defaultValue={branch}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Status<select name="status" defaultValue={status}>{STATUS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label>Search<input name="q" defaultValue={search} placeholder="Name or SKU" maxLength={80} /></label>
      <button className="button">Filter</button>{(branch || status || search) && <Link href="/workspace/inventory">Clear filters</Link>}
    </form>
    <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Branch</th><th>On hand</th><th>Alert at</th><th>Status</th>{ov.costs_visible && <th>Value</th>}</tr></thead><tbody>
      {items.map(r => <tr key={`${r.branch_id}:${r.product_id}`}><td>{r.name}</td><td>{r.sku}</td><td>{r.branch_name}</td><td>{r.quantity}</td><td>{r.low_stock_threshold}</td><td>{LABEL[r.status]}</td>{ov.costs_visible && <td>{r.value_minor === null ? "-" : formatMoney(BigInt(r.value_minor))}</td>}</tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No products match these filters.</p>}</div>
    <nav className="pagination" aria-label="Inventory pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
    {canCount && <section className="setup-card">
      <h2>Stock counts</h2>
      <p className="muted">Count what is physically on the shelves. Applying a count adjusts stock by the difference from the system quantity when the count started, so sales made while counting are never lost.</p>
      <form action={startCount} className="header-actions">
        <label>Branch<select name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Count name<input name="name" required minLength={2} maxLength={120} placeholder="e.g. Monthly count" /></label>
        <button className="button">Start count</button>
      </form>
      {!!counts?.length && <div className="table-wrap"><table><thead><tr><th>Count</th><th>Branch</th><th>Started</th><th>Status</th></tr></thead><tbody>
        {counts.map(c => <tr key={c.id}><td><Link prefetch={false} href={`/workspace/inventory/counts/${c.id}`}>{c.name}</Link></td><td>{branchName.get(c.branch_id) ?? "-"}</td><td>{new Date(c.created_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}</td><td>{c.status}</td></tr>)}
      </tbody></table></div>}
    </section>}
  </main>;
}
