import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Wallet } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { parseSaleDateRange } from "@/features/sales/date-filters";
import { PageHeader, StatCard } from "@/components/ui/page";
import { recordExpense, voidExpense } from "@/features/finance/expense-actions";

type Expense = { id: string; expense_date: string; amount_minor: number | string; payee: string | null; payment_method: string; reference: string | null; notes: string | null; status: "posted" | "voided"; void_reason: string | null; category: string; branch_name: string };
type Summary = { sales_minor: number | string; tax_minor: number | string; refunds_minor: number | string; expenses_minor: number | string; by_category: { category: string; amount_minor: number | string }[]; net_before_cogs_minor: number | string | null };
const money = (v: number | string) => formatMoney(BigInt(v));

export default async function FinancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  if (!ws.can(["finance.write", "reports.read"])) return <main className="workspace workspace-panel"><p role="alert" className="error">You do not have access to finance.</p></main>;
  const { client, organizationId } = ws;
  const canWrite = ws.can("finance.write");
  const f = singleValueParams(await searchParams);
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(f.from || `${today.slice(0, 7)}-01`, f.to || today);
  const okRange = !invalidDate && !invalidOrder;
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const [summaryRes, listRes] = okRange ? await Promise.all([
    client.rpc("finance_summary", { p_organization_id: organizationId, p_branch_id: branch || null, p_from: from || null, p_to: to || null }),
    client.rpc("expense_list", { p_organization_id: organizationId, p_branch_id: branch || null, p_category_id: null, p_from: from || null, p_to: to || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE }),
  ]) : [{ data: null, error: null }, { data: null, error: null }];
  if (summaryRes.error || listRes.error) throw new Error("Unable to load finance");
  const summary = summaryRes.data as Summary | null;
  const { items, hasNextPage } = getPageWindow((listRes.data ?? []) as Expense[]);
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), branch, from: from ?? "", to: to ?? "" })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Wallet} title="Finance & expenses" description="Record business expenses and see them next to your sales for the period." />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <form className="search-bar">
      <label>Branch<select name="branch" defaultValue={branch}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>From<input type="date" name="from" defaultValue={from} /></label><label>To<input type="date" name="to" defaultValue={to} /></label>
      <button className="button">Apply</button>{(branch || f.from || f.to) && <Link href="/workspace/finance">Clear filters</Link>}
    </form>
    {invalidDate && <p role="alert" className="error">Enter valid calendar dates for the filter.</p>}
    {invalidOrder && <p role="alert" className="error">The start date must be on or before the end date.</p>}
    {summary && <section className="metric-grid">
      <StatCard label="Sales (incl. tax)" value={money(summary.sales_minor)} />
      <StatCard label="Tax collected" value={money(summary.tax_minor)} />
      <StatCard label="Refunds" value={money(summary.refunds_minor)} />
      <StatCard label="Expenses" value={money(summary.expenses_minor)} />
      {summary.net_before_cogs_minor !== null && <StatCard label="Sales less tax, refunds and expenses" value={money(summary.net_before_cogs_minor)} hint="Before cost of goods sold" />}
    </section>}
    {!!summary?.by_category.length && <section className="setup-card"><h2>Expenses by category</h2><ul>{summary.by_category.map(c => <li key={c.category}>{c.category}: {money(c.amount_minor)}</li>)}</ul></section>}
    {canWrite && <section className="setup-card"><h2>Record an expense</h2>
      <form action={recordExpense} className="search-bar">
        <input type="hidden" name="requestKey" value={randomUUID()} />
        <label>Branch<select name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Category<input name="category" required minLength={2} maxLength={60} placeholder="Rent, Utilities, Salaries…" /></label>
        <label>Amount (PKR)<input name="amount" required inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" placeholder="2500.00" /></label>
        <label>Date<input type="date" name="date" required defaultValue={today} max={today} /></label>
        <label>Paid by<select name="method"><option value="cash">Cash</option><option value="bank">Bank transfer</option><option value="card">Card</option><option value="other">Other</option></select></label>
        <label>Payee<input name="payee" maxLength={160} /></label><label>Reference<input name="reference" maxLength={80} /></label><label>Notes<input name="notes" maxLength={500} /></label>
        <button className="button">Record expense</button>
      </form></section>}
    {okRange && <>
    <div className="table-wrap"><table><thead><tr><th>Date</th><th>Category</th><th>Branch</th><th>Payee</th><th>Method</th><th>Amount</th><th>Status</th>{canWrite && <th>Void</th>}</tr></thead><tbody>
      {items.map(e => <tr key={e.id}>
        <td>{e.expense_date}</td><td>{e.category}{e.notes && <><br /><small className="muted">{e.notes}</small></>}</td><td>{e.branch_name}</td><td>{e.payee ?? "-"}{e.reference && <><br /><small className="muted">{e.reference}</small></>}</td>
        <td>{e.payment_method}</td><td>{money(e.amount_minor)}</td><td>{e.status === "voided" ? `Voided: ${e.void_reason}` : "Posted"}</td>
        {canWrite && <td>{e.status === "posted" && <form action={voidExpense} className="header-actions"><input type="hidden" name="expenseId" value={e.id} /><input name="reason" required minLength={3} maxLength={240} placeholder="Reason" aria-label="Reason for voiding" /><button className="button secondary">Void</button></form>}</td>}
      </tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No expenses recorded for these filters.</p>}</div>
    <nav className="pagination" aria-label="Expense pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
    </>}
  </main>;
}
