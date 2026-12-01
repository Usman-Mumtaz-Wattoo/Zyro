import { formatInvoiceNumber } from "@/features/sales/invoice-label";
import { hasPermission } from "@/lib/permissions";
import { ReceiptText as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { formatMoney } from "@/lib/money/calculate";
import { getPageRange, getPageWindow } from "@/lib/page-window";
import { pakistanDayAfterStart, pakistanDayStart, parseSaleDateRange } from "@/features/sales/date-filters";

export default async function SalesHistory({ searchParams }: { searchParams: Promise<{ page?: string; from?: string; to?: string }> }) {
  const { client, organizationId, role } = await requireWorkspace("sales.read");
  const filters = await searchParams;
  const page = Math.max(1, Math.min(10000, Number.parseInt(filters.page ?? "1", 10) || 1));
  const dateRange = parseSaleDateRange(filters.from, filters.to);
  const { from, to, invalidDate, invalidOrder } = dateRange;
  let query = client.from("sales").select("id,branch_id,invoice_number,payment_method,status,total_minor,currency,created_at").eq("organization_id", organizationId).order("created_at", { ascending: false }).order("id").range(...getPageRange(page));
  if (from) query = query.gte("created_at", pakistanDayStart(from));
  if (to) query = query.lt("created_at", pakistanDayAfterStart(to));
  const { data, error } = await query;
  if (error) throw new Error("Unable to load sales history");
  const { items: sales, hasNextPage } = getPageWindow(data ?? []);
  const branchIds = [...new Set(sales.map(s => s.branch_id))];
  const { data: branches } = branchIds.length ? await client.from("branches").select("id,name").eq("organization_id",organizationId).in("id",branchIds) : { data: [] };
  return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace">← WORKSPACE</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Sales history</h1><p className="muted">Completed invoices for your accessible branches.</p></div><div className="header-actions"><Link className="button secondary" href="/workspace/sales/scan">Scan invoice</Link>{hasPermission(role, "pos.sell") && <Link className="button" href="/workspace/pos">New sale</Link>}</div></header>
    <form className="search-bar"><label>From<input type="date" name="from" defaultValue={from}/></label><label>To<input type="date" name="to" defaultValue={to}/></label><button className="button">Filter</button>{(filters.from || filters.to) && <Link href="/workspace/sales">Clear filters</Link>}</form>{invalidDate && <p role="alert" className="error">Enter valid calendar dates for the filter.</p>}{invalidOrder && <p role="alert" className="error">The start date must be on or before the end date.</p>}
    <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Date (PKT)</th><th>Branch</th><th>Method</th><th>Status</th><th>Total</th></tr></thead><tbody>{sales.map(s => <tr key={s.id}><td><Link href={`/workspace/sales/${s.id}`}>{formatInvoiceNumber(s.invoice_number)}</Link></td><td>{new Date(s.created_at).toLocaleString("en-PK",{timeZone:"Asia/Karachi"})}</td><td>{branches?.find(b=>b.id===s.branch_id)?.name ?? "Branch"}</td><td>{s.payment_method}</td><td>{s.status}</td><td>{formatMoney(BigInt(s.total_minor))}</td></tr>)}</tbody></table>{!sales.length&&<p className="empty-state">No sales match this date range.</p>}</div>
    <nav className="pagination" aria-label="Sales pages">{page>1&&<Link href={`?${new URLSearchParams({page:String(page-1),from,to})}`}>← Previous</Link>}<span>Page {page}</span>{hasNextPage&&<Link href={`?${new URLSearchParams({page:String(page+1),from,to})}`}>Next →</Link>}</nav>
  </main>;
}
