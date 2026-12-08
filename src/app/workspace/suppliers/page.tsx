import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { Store } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { PageHeader } from "@/components/ui/page";
import { createSupplier, updateSupplier } from "@/features/inventory/supplier-actions";

type Supplier = { id: string; name: string; phone: string | null; email: string | null; address: string | null; contact_person: string | null; tax_number: string | null; payment_terms_days: number | null; notes: string | null; active: boolean; received_orders: number; received_minor: number | string; draft_orders: number; draft_minor: number | string; last_received_at: string | null };

function Fields({ s }: { s?: Supplier }) {
  return <>
    <label>Name<input name="name" required minLength={2} maxLength={160} defaultValue={s?.name} /></label>
    <label>Contact person<input name="contactPerson" maxLength={120} defaultValue={s?.contact_person ?? ""} /></label>
    <label>Phone<input name="phone" maxLength={40} defaultValue={s?.phone ?? ""} /></label>
    <label>Email<input name="email" type="email" maxLength={160} defaultValue={s?.email ?? ""} /></label>
    <label>Address<input name="address" maxLength={300} defaultValue={s?.address ?? ""} /></label>
    <label>NTN / tax number<input name="taxNumber" maxLength={40} defaultValue={s?.tax_number ?? ""} /></label>
    <label>Payment terms (days)<input name="terms" inputMode="numeric" pattern="\d{0,3}" maxLength={3} defaultValue={s?.payment_terms_days ?? ""} /></label>
    <label>Notes<input name="notes" maxLength={1000} defaultValue={s?.notes ?? ""} /></label>
  </>;
}

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const f = singleValueParams(await searchParams);
  const status = f.status === "active" || f.status === "inactive" ? f.status : "";
  const search = (f.q ?? "").slice(0, 80);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const { data, error } = await client.rpc("supplier_directory", { p_organization_id: organizationId, p_search: search || null, p_status: status || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE });
  if (error) throw new Error("Unable to load suppliers");
  const { items, hasNextPage } = getPageWindow((data ?? []) as Supplier[]);
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), q: search, status })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Store} title="Suppliers" description="Who you buy from, how you pay them, and what you have ordered and received." actions={<Link className="button secondary" href="/workspace/purchasing">Purchasing</Link>} />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="setup-card"><h2>Add a supplier</h2><form action={createSupplier} className="search-bar"><Fields /><button className="button">Add supplier</button></form></section>
    <form className="search-bar">
      <label>Status<select name="status" defaultValue={status}><option value="">All</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <label>Search<input name="q" defaultValue={search} placeholder="Name or phone" maxLength={80} /></label>
      <button className="button">Filter</button>{(status || search) && <Link href="/workspace/suppliers">Clear filters</Link>}
    </form>
    <div className="table-wrap"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Terms</th><th>Received</th><th>Open drafts</th><th>Last received</th><th>Status</th></tr></thead><tbody>
      {items.map(s => <tr key={s.id}>
        <td><details><summary>{s.name}</summary>
          <form action={updateSupplier} className="search-bar"><input type="hidden" name="supplierId" value={s.id} /><Fields s={s} />
            <label>Status<select name="active" defaultValue={String(s.active)}><option value="true">Active</option><option value="false">Inactive</option></select></label>
            <button className="button">Save changes</button></form></details></td>
        <td>{s.contact_person ?? "-"}<br /><small className="muted">{[s.phone, s.email].filter(Boolean).join(" · ") || "-"}</small></td>
        <td>{s.payment_terms_days === null ? "-" : `${s.payment_terms_days} days`}</td>
        <td>{s.received_orders} · {formatMoney(BigInt(s.received_minor))}</td>
        <td>{s.draft_orders} · {formatMoney(BigInt(s.draft_minor))}</td>
        <td>{s.last_received_at ? new Date(s.last_received_at).toLocaleDateString("en-PK", { timeZone: "Asia/Karachi" }) : "-"}</td>
        <td>{s.active ? "Active" : "Inactive"}</td>
      </tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No suppliers match these filters.</p>}</div>
    <nav className="pagination" aria-label="Supplier pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
  </main>;
}
