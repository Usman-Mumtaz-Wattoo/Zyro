import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { ArrowLeftRight } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { PageHeader } from "@/components/ui/page";
import { WorkspaceTabs } from "@/components/workspace-tabs";
import { cancelTransfer, closeTransferShort, createTransferOrder, dispatchTransfer, receiveTransfer } from "@/features/transfers/order-actions";

type Item = { product_id: string; name: string; sku: string; quantity: number; received_qty: number };
type Transfer = { id: string; status: string; notes: string | null; created_at: string; source_name: string; destination_name: string; can_source: boolean; can_destination: boolean; close_reason: string | null; items: Item[] };
const LABEL: Record<string, string> = { draft: "Draft", in_transit: "In transit", partially_received: "Partly received", received: "Received", cancelled: "Cancelled", closed_short: "Closed short" };
const STATUSES = ["", "draft", "in_transit", "partially_received", "received", "cancelled", "closed_short"];

export default async function TransferOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const f = singleValueParams(await searchParams);
  const status = STATUSES.includes(f.status ?? "") ? f.status ?? "" : "";
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const [branches, res, products] = await Promise.all([
    accessibleBranches(client, organizationId),
    client.rpc("transfer_orders_list", { p_organization_id: organizationId, p_status: status || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE }),
    client.from("products").select("id,name,sku").eq("organization_id", organizationId).eq("active", true).order("name").limit(500),
  ]);
  if (res.error || products.error) throw new Error("Unable to load transfers");
  const { items, hasNextPage } = getPageWindow((res.data ?? []) as Transfer[]);
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), status })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/transfers">← STOCK TRANSFERS</Link>
    <PageHeader icon={ArrowLeftRight} title="Transfer orders" description="Plan a transfer, dispatch it when goods leave, and receive it at the other branch, in full or in parts." />
    <WorkspaceTabs label="Stock transfers" selected="/workspace/transfers/orders" tabs={[["/workspace/transfers/orders", "Transfer orders"], ["/workspace/transfers", "Direct transfers"]]} />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="setup-card"><h2>New transfer</h2>
      <form action={createTransferOrder}><input type="hidden" name="requestKey" value={randomUUID()} />
        <div className="search-bar">
          <label>From<select name="source" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>To<select name="destination" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label>Notes<input name="notes" maxLength={500} /></label></div>
        {[0, 1, 2, 3, 4, 5, 6, 7].slice(0, 5).map(i => <div className="search-bar" key={i}>
          <label>Product<select name={`product${i}`} defaultValue=""><option value="">-</option>{(products.data ?? []).map(p => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}</select></label>
          <label>Quantity<input name={`qty${i}`} inputMode="numeric" pattern="\d{0,7}" maxLength={7} /></label></div>)}
        <button className="button">Create draft transfer</button></form></section>
    <form className="search-bar"><label>Status<select name="status" defaultValue={status}>{STATUSES.map(s => <option key={s} value={s}>{s ? LABEL[s] : "All"}</option>)}</select></label><button className="button">Filter</button></form>
    {items.map(t => <section key={t.id} className="setup-card">
      <h2>{t.source_name} → {t.destination_name} · {LABEL[t.status]}</h2>
      <p className="muted">Created {new Date(t.created_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}{t.notes ? ` · ${t.notes}` : ""}{t.close_reason ? ` · Closed short: ${t.close_reason}` : ""}</p>
      {["in_transit", "partially_received"].includes(t.status) && t.can_destination
        ? <form action={receiveTransfer}><input type="hidden" name="transferId" value={t.id} /><input type="hidden" name="requestKey" value={randomUUID()} />
            <div className="table-wrap"><table><thead><tr><th>Product</th><th>Sent</th><th>Received</th><th>Receive now</th></tr></thead><tbody>
              {t.items.map(i => <tr key={i.product_id}><td>{i.name} <small className="muted">{i.sku}</small></td><td>{i.quantity}</td><td>{i.received_qty}</td>
                <td>{i.quantity - i.received_qty > 0 ? <input name={`recv:${i.product_id}`} inputMode="numeric" pattern="\d{0,7}" maxLength={7} placeholder={`up to ${i.quantity - i.received_qty}`} aria-label={`Receive ${i.name}`} /> : "Done"}</td></tr>)}
            </tbody></table></div><button className="button">Record receipt</button></form>
        : <div className="table-wrap"><table><thead><tr><th>Product</th><th>Sent</th><th>Received</th></tr></thead><tbody>
            {t.items.map(i => <tr key={i.product_id}><td>{i.name} <small className="muted">{i.sku}</small></td><td>{i.quantity}</td><td>{i.received_qty}</td></tr>)}</tbody></table></div>}
      <div className="header-actions">
        {t.status === "draft" && t.can_source && <form action={dispatchTransfer}><input type="hidden" name="transferId" value={t.id} /><button className="button">Dispatch</button></form>}
        {["draft", "in_transit"].includes(t.status) && t.can_source && <form action={cancelTransfer}><input type="hidden" name="transferId" value={t.id} /><button className="button secondary">Cancel</button></form>}
        {t.status === "partially_received" && <form action={closeTransferShort} className="header-actions"><input type="hidden" name="transferId" value={t.id} />
          <input name="reason" required minLength={3} maxLength={240} placeholder="Why won't the rest arrive?" aria-label="Reason" /><button className="button secondary">Close short</button></form>}
      </div></section>)}
    {!items.length && <p className="empty-state">No transfers yet.</p>}
    <nav className="pagination" aria-label="Transfer pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
  </main>;
}
