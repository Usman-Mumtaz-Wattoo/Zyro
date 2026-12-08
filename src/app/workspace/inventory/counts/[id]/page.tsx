import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ClipboardList } from "lucide-react";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PageHeader, StatCard } from "@/components/ui/page";
import { applyCount, cancelCount, saveCountLines } from "@/features/inventory/count-actions";

type Line = { product_id: string; name: string; sku: string; expected_qty: number; counted_qty: number | null };
type Detail = { id: string; name: string; status: "open" | "applied" | "cancelled"; branch_name: string; total_lines: number; counted_lines: number; variance_lines: number; lines: Line[] };
const PER_PAGE = 100;

export default async function CountPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const f = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const { data, error } = await client.rpc("stock_count_detail", { p_organization_id: organizationId, p_count_id: id, p_limit: PER_PAGE, p_offset: (page - 1) * PER_PAGE });
  if (error) { if (error.code === "22023") notFound(); throw new Error("Unable to load the count"); }
  const d = data as Detail;
  const open = d.status === "open";
  const pages = Math.max(1, Math.ceil(d.total_lines / PER_PAGE));
  const href = (n: number) => `/workspace/inventory/counts/${id}?page=${n}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/inventory">← INVENTORY</Link>
    <PageHeader icon={ClipboardList} title={d.name} description={`${d.branch_name} · ${d.status === "open" ? "Open" : d.status === "applied" ? "Applied" : "Cancelled"}`} />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="metric-grid">
      <StatCard label="Products" value={d.total_lines} /><StatCard label="Counted" value={d.counted_lines} /><StatCard label="Differences" value={d.variance_lines} />
    </section>
    <form action={saveCountLines}>
      <input type="hidden" name="countId" value={id} />
      <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>System qty</th><th>Counted</th><th>Difference</th></tr></thead><tbody>
        {d.lines.map(l => { const diff = l.counted_qty === null ? null : l.counted_qty - l.expected_qty; return <tr key={l.product_id}>
          <td>{l.name}</td><td>{l.sku}</td><td>{l.expected_qty}</td>
          <td>{open ? <input type="number" inputMode="numeric" min={0} max={999999999} step={1} name={`qty:${l.product_id}`} defaultValue={l.counted_qty ?? ""} aria-label={`Counted quantity for ${l.name}`} /> : l.counted_qty ?? "-"}</td>
          <td>{diff === null ? "-" : diff > 0 ? `+${diff}` : diff}</td></tr>; })}
      </tbody></table></div>
      {open && <button className="button">Save counted quantities</button>}
    </form>
    <nav className="pagination" aria-label="Count pages">{page > 1 && <Link href={href(page - 1)}>← Previous</Link>}<span>Page {page} of {pages}</span>{page < pages && <Link href={href(page + 1)}>Next →</Link>}</nav>
    {open && <section className="setup-card">
      <h2>Finish this count</h2>
      <p className="muted">Only products you entered a quantity for are adjusted. Blank rows are left as they are. Applying cannot be undone; stock changes are recorded in the movement history and audit log.</p>
      <form action={applyCount}><input type="hidden" name="countId" value={id} />
        <label><input type="checkbox" name="confirm" value="yes" required /> I confirm these counted quantities are correct and stock should be adjusted.</label>
        <button className="button">Apply count</button></form>
      <form action={cancelCount}><input type="hidden" name="countId" value={id} /><button className="button secondary">Cancel count</button></form>
    </section>}
  </main>;
}
