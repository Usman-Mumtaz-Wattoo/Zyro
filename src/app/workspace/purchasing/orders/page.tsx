import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Truck } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { PageHeader } from "@/components/ui/page";
import { WorkspaceTabs } from "@/components/workspace-tabs";
import { cancelOrder, decideOrder, receiveOrder, saveApprovalThreshold } from "@/features/purchasing/order-actions";

type Item = { product_id: string; name: string; quantity: number; received_qty: number; unit_cost_minor: number | string };
type Order = { id: string; status: string; approval_status: string; receiving_status: string; total_minor: number | string; invoice_reference: string | null; created_at: string; decision_note: string | null; supplier_name: string; branch_name: string; items: Item[] };
const FILTERS = [["", "All"], ["awaiting_approval", "Awaiting approval"], ["open", "Open"], ["received", "Received"], ["cancelled", "Cancelled"]] as const;
const money = (v: number | string) => formatMoney(BigInt(v));
function label(o: Order) {
  if (o.status === "cancelled") return o.approval_status === "rejected" ? "Rejected" : "Cancelled";
  if (o.status === "received") return "Received";
  if (o.approval_status === "pending") return "Awaiting approval";
  return o.receiving_status === "partial" ? "Partly received" : "Open";
}

export default async function PurchaseOrdersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace("inventory.write");
  const { client, organizationId } = ws;
  const f = singleValueParams(await searchParams);
  const status = FILTERS.some(([v]) => v === f.status) ? f.status ?? "" : "";
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const { data, error } = await client.rpc("purchase_orders_overview", { p_organization_id: organizationId, p_status: status || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE });
  if (error) throw new Error("Unable to load purchase orders");
  const { approval_threshold_minor, orders } = data as { approval_threshold_minor: number | string | null; orders: Order[] };
  const { items, hasNextPage } = getPageWindow(orders);
  const isOwner = ws.can("settings.write");
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), status })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/purchasing">← PURCHASING</Link>
    <PageHeader icon={Truck} title="Purchase orders" description="Approve larger orders, receive deliveries in parts, and keep a clear record of what arrived." />
    <WorkspaceTabs label="Purchasing" selected="/workspace/purchasing/orders" tabs={[["/workspace/purchasing/orders", "Purchase orders"], ["/workspace/purchasing", "+ New PO"], ["/workspace/suppliers", "Suppliers"]]} />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    {isOwner && <section className="setup-card"><h2>Approval rule</h2>
      <p className="muted">Orders at or above this total wait for the owner&apos;s approval before they can be received. Leave empty to turn approvals off.{approval_threshold_minor !== null && ` Currently ${money(approval_threshold_minor)}.`}</p>
      <form action={saveApprovalThreshold} className="search-bar"><label>Approval threshold (PKR)<input name="threshold" inputMode="decimal" pattern="[0-9,]*(\.[0-9]{1,2})?" defaultValue={approval_threshold_minor === null ? "" : (Number(approval_threshold_minor) / 100).toFixed(2)} /></label><button className="button">Save</button></form></section>}
    <form className="search-bar"><label>Show<select name="status" defaultValue={status}>{FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label><button className="button">Filter</button></form>
    {items.map(o => <section key={o.id} className="setup-card">
      <h2>{o.supplier_name} · {money(o.total_minor)} · {label(o)}</h2>
      <p className="muted">{o.branch_name} · {new Date(o.created_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" })}{o.invoice_reference ? ` · ${o.invoice_reference}` : ""}{o.decision_note ? ` · Note: ${o.decision_note}` : ""}</p>
      {o.status === "draft" && o.approval_status !== "pending"
        ? <form action={receiveOrder}><input type="hidden" name="orderId" value={o.id} /><input type="hidden" name="requestKey" value={randomUUID()} />
            <div className="table-wrap"><table><thead><tr><th>Product</th><th>Ordered</th><th>Received</th><th>Unit cost</th><th>Receive now</th></tr></thead><tbody>
              {o.items.map(i => <tr key={i.product_id}><td>{i.name}</td><td>{i.quantity}</td><td>{i.received_qty}</td><td>{money(i.unit_cost_minor)}</td>
                <td>{i.quantity > i.received_qty ? <input name={`recv:${i.product_id}`} inputMode="numeric" pattern="\d{0,7}" maxLength={7} placeholder={`up to ${i.quantity - i.received_qty}`} aria-label={`Receive ${i.name}`} /> : "Done"}</td></tr>)}
            </tbody></table></div><button className="button">Record delivery</button></form>
        : <div className="table-wrap"><table><thead><tr><th>Product</th><th>Ordered</th><th>Received</th><th>Unit cost</th></tr></thead><tbody>
            {o.items.map(i => <tr key={i.product_id}><td>{i.name}</td><td>{i.quantity}</td><td>{i.received_qty}</td><td>{money(i.unit_cost_minor)}</td></tr>)}</tbody></table></div>}
      <div className="header-actions">
        {o.approval_status === "pending" && o.status === "draft" && isOwner && <form action={decideOrder} className="header-actions"><input type="hidden" name="orderId" value={o.id} />
          <input name="note" maxLength={240} placeholder="Note (required to reject)" aria-label="Decision note" />
          <button className="button" name="decision" value="approve">Approve</button><button className="button secondary" name="decision" value="reject">Reject</button></form>}
        {o.status === "draft" && o.receiving_status === "none" && <form action={cancelOrder} className="header-actions"><input type="hidden" name="orderId" value={o.id} />
          <input name="reason" required minLength={3} maxLength={240} placeholder="Reason to cancel" aria-label="Reason to cancel" /><button className="button secondary">Cancel order</button></form>}
      </div></section>)}
    {!items.length && <p className="empty-state">No purchase orders match.</p>}
    <nav className="pagination" aria-label="Order pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
  </main>;
}
