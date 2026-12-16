import { singleValueParams } from "@/lib/query-params";
import { formatInvoiceNumber } from "@/features/sales/invoice-label";
import { ReceiptText as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { formatMoney } from "@/lib/money/calculate";
import { getPageRange, getPageWindow } from "@/lib/page-window";
import { pakistanDayAfterStart, pakistanDayStart, parseSaleDateRange } from "@/features/sales/date-filters";
import { z } from "zod";

type SaleRow = {
  id: string;
  branch_id: string;
  invoice_number: number;
  payment_method: "cash" | "card" | "credit";
  status: string;
  total_minor: number;
  created_at: string;
  payments: { method: "cash" | "card" }[];
};

export default async function SalesHistory({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId, can } = await requireWorkspace("sales.read");
  const filters = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(filters.page ?? "1", 10) || 1));
  const dateRange = parseSaleDateRange(filters.from, filters.to);
  const { from, to, invalidDate, invalidOrder } = dateRange;
  const okRange = !invalidDate && !invalidOrder;
  const method = filters.method === "cash" || filters.method === "card" || filters.method === "credit" ? filters.method : "";
  const status = ["completed", "voided"].includes(filters.status ?? "") ? filters.status! : "";
  const digits = (filters.invoice ?? "").replace(/\D/g, "").slice(0, 12);
  const invoiceNo = digits;
  // RLS also scopes sales to the signed-in member; a UUID filter cannot widen it.
  const branchFilter = z.uuid().safeParse(filters.branch).data ?? "";
  const extra = { method, status, branch: branchFilter, invoice: invoiceNo };
  // Keep the complete tender list even when filtering on one tender.
  const columns = "id,branch_id,invoice_number,payment_method,status,total_minor,currency,created_at,payments(method)" as const;
  const base = client.from("sales").select(method && method !== "credit" ? `${columns},matching_tender:payments!inner(method)` : columns);
  let query = base.eq("organization_id", organizationId).order("created_at", { ascending: false }).order("id").range(...getPageRange(page));
  if (method === "credit") query = query.eq("payment_method", "credit");
  else if (method) query = query.eq("matching_tender.method", method);
  if (status) query = query.eq("status", status);
  if (branchFilter) query = query.eq("branch_id", branchFilter);
  if (invoiceNo) query = query.eq("invoice_number", Number(invoiceNo));
  if (from) query = query.gte("created_at", pakistanDayStart(from));
  if (to) query = query.lt("created_at", pakistanDayAfterStart(to));
  const [branchResult, salesResult] = await Promise.all([
    client.from("branches").select("id,name").eq("organization_id", organizationId).order("name"),
    okRange ? query.overrideTypes<SaleRow[], { merge: false }>() : Promise.resolve({ data: null, error: null }),
  ]);
  if (branchResult.error) throw new Error("Unable to load sales branches");
  const branchOptions = branchResult.data ?? [];
  const selectedBranch = branchOptions.some(branch => branch.id === branchFilter) ? branchFilter : "";
  const { data, error } = salesResult;
  if (error) throw new Error("Unable to load sales history");
  const { items: sales, hasNextPage } = getPageWindow(data ?? []);
  const branchNames = new Map(branchOptions.map(branch => [branch.id, branch.name]));
  return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace">← WORKSPACE</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Sales history</h1><p className="muted">Completed invoices for your accessible branches.</p></div><div className="header-actions"><Link className="button secondary" href="/workspace/sales/scan">Scan invoice</Link>{can("pos.sell") && <Link className="button" href="/workspace/pos">New sale</Link>}</div></header>
    <form className="search-bar"><label>From<input type="date" name="from" defaultValue={from}/></label><label>To<input type="date" name="to" defaultValue={to}/></label><label>Invoice no.<input name="invoice" defaultValue={invoiceNo} inputMode="numeric" maxLength={12} placeholder="e.g. 1042" /></label><label>Method<select name="method" defaultValue={method}><option value="">Any</option><option value="cash">Cash</option><option value="card">Card</option><option value="credit">Credit / Khata</option></select></label><label>Status<select name="status" defaultValue={status}><option value="">Any</option><option value="completed">Completed</option><option value="voided">Voided</option></select></label>{branchOptions.length > 1 && <label>Branch<select name="branch" defaultValue={selectedBranch}><option value="">All</option>{branchOptions.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>}<button className="button">Filter</button>{(filters.from || filters.to || method || status || branchFilter || invoiceNo) && <Link href="/workspace/sales">Clear filters</Link>}</form>{invalidDate && <p role="alert" className="error">Enter valid calendar dates for the filter.</p>}{invalidOrder && <p role="alert" className="error">The start date must be on or before the end date.</p>}
    {okRange && <>
    <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Date (PKT)</th><th>Branch</th><th>Method</th><th>Status</th><th>Total</th></tr></thead><tbody>{sales.map(s => <tr key={s.id}><td><Link prefetch={false} href={`/workspace/sales/${s.id}`}>{formatInvoiceNumber(s.invoice_number)}</Link></td><td>{new Date(s.created_at).toLocaleString("en-PK",{timeZone:"Asia/Karachi"})}</td><td>{branchNames.get(s.branch_id) ?? "Branch"}</td><td>{new Set(s.payments.map(p => p.method)).size > 1 ? "Split" : s.payment_method === "credit" ? "Credit / Khata" : (s.payments[0]?.method ?? s.payment_method) === "cash" ? "Cash" : "Card"}</td><td>{s.status}</td><td>{formatMoney(BigInt(s.total_minor))}</td></tr>)}</tbody></table>{!sales.length&&<p className="empty-state">No sales match these filters.</p>}</div>
    <nav className="pagination" aria-label="Sales pages">{page>1&&<Link href={`?${new URLSearchParams({page:String(page-1),from,to,...extra})}`}>← Previous</Link>}<span>Page {page}</span>{hasNextPage&&<Link href={`?${new URLSearchParams({page:String(page+1),from,to,...extra})}`}>Next →</Link>}</nav>
    </>}
  </main>;
}
