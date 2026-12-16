import { ArrowRightLeft as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { TransferForm } from "@/features/inventory/transfer-form";
import { WorkspaceTabs } from "@/components/workspace-tabs";

export default async function TransfersPage() {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const [branches, products, transfers] = await Promise.all([
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
    client.from("products").select("id,name,sku").eq("organization_id", organizationId).eq("active", true).order("name").limit(500),
    client.from("inventory_transfers").select("id,source_branch_id,destination_branch_id,product_id,quantity,reason,created_at").eq("organization_id", organizationId).order("created_at", { ascending: false }).limit(50),
  ]);
  if (branches.error || products.error || transfers.error) throw new Error("Unable to load stock transfers");
  const branchList = branches.data ?? [];
  const productList = products.data ?? [];
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Stock transfers</h1><p className="muted">Move inventory between branches and keep a traceable movement record.</p></div></header>
    <WorkspaceTabs label="Stock transfers" selected="/workspace/transfers" tabs={[["/workspace/transfers/orders", "Transfer orders"], ["/workspace/transfers", "Direct transfers"]]} />
    <div className="content-columns"><section className="setup-card"><h2>Transfer stock</h2>
      {branchList.length < 2 ? <p className="notice">Add at least two active branches to transfer stock.</p> : productList.length === 0 ? <p className="notice">Add an active product before transferring stock.</p> : <TransferForm branches={branchList} products={productList} />}
    </section><aside className="setup-card"><h2>How transfers work</h2><p>Stock is deducted from the source and added to the destination together. The system checks available source stock and records both movements.</p></aside></div>
    <section className="setup-card"><h2>Recent transfers</h2><div className="table-wrap"><table><thead><tr><th>Date</th><th>Product</th><th>From</th><th>To</th><th>Qty</th><th>Reason</th></tr></thead><tbody>
      {(transfers.data ?? []).map(t => <tr key={t.id}><td>{new Date(t.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</td><td>{productList.find(p => p.id === t.product_id)?.name ?? "Product"}</td><td>{branchList.find(b => b.id === t.source_branch_id)?.name ?? "Branch"}</td><td>{branchList.find(b => b.id === t.destination_branch_id)?.name ?? "Branch"}</td><td>{t.quantity}</td><td>{t.reason}</td></tr>)}
    </tbody></table>{!transfers.data?.length && <p className="empty-state">No stock transfers recorded yet.</p>}</div></section>
  </main>;
}
