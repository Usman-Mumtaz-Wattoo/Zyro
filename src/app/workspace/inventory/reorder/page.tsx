import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { PackagePlus } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PageHeader } from "@/components/ui/page";

type Row = { branch_id: string; branch_name: string; product_id: string; name: string; sku: string; quantity: number; low_stock_threshold: number; status: "ok" | "low" | "out" };

export default async function ReorderSuggestions({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  if (!ws.can(["inventory.write", "reports.read"])) return <main className="workspace workspace-panel"><p role="alert" className="error">You do not have access to reorder suggestions.</p></main>;
  const { client, organizationId } = ws;
  const f = singleValueParams(await searchParams);
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const read = async (status: "out" | "low") => {
    const { data, error } = await client.rpc("inventory_overview", { p_organization_id: organizationId, p_branch_id: branch || null, p_search: null, p_status: status, p_limit: 100, p_offset: 0 });
    if (error) throw new Error("Unable to load reorder suggestions");
    return (data as { rows: Row[] }).rows;
  };
  const rows = [...await read("out"), ...await read("low")];
  const suggest = (r: Row) => Math.max(r.low_stock_threshold * 2 - r.quantity, r.low_stock_threshold, 1);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/inventory">← INVENTORY CONTROL</Link>
    <PageHeader icon={PackagePlus} title="Reorder suggestions" description="Products at or below their alert level. The suggested quantity brings stock back to twice the alert level; adjust it to your own buying judgement." />
    <form className="search-bar"><label>Branch<select name="branch" defaultValue={branch}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><button className="button">Filter</button></form>
    <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Branch</th><th>On hand</th><th>Alert at</th><th>Status</th><th>Suggested order</th></tr></thead><tbody>
      {rows.map(r => <tr key={`${r.branch_id}:${r.product_id}`}><td>{r.name}</td><td>{r.sku}</td><td>{r.branch_name}</td><td>{r.quantity}</td><td>{r.low_stock_threshold}</td><td>{r.status === "out" ? "Out of stock" : "Low"}</td><td><strong>{suggest(r)}</strong></td></tr>)}
    </tbody></table>{!rows.length && <p className="empty-state">Nothing needs reordering right now.</p>}</div>
    {ws.can("inventory.write") && rows.length > 0 && <p><Link href="/workspace/purchasing">Create a purchase order →</Link></p>}
    {rows.length >= 100 && <p className="small-note">Showing the first 100 items in each status.</p>}
  </main>;
}
