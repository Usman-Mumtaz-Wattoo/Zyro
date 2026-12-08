import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Landmark } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { formatMoney } from "@/lib/money/calculate";
import { PageHeader } from "@/components/ui/page";
import { cashMovement, closeRegister, openRegister } from "@/features/registers/actions";

type Detail = { opening_float_minor: number | string; cash_sales_minor: number | string; cash_refunds_minor: number | string; cash_in_minor: number | string; cash_out_minor: number | string; expected_cash_minor: number | string };
type Session = { id: string; branch_name: string; branch_id: string; opened_at: string; closed_at: string | null; status: "open" | "closed"; counted_cash_minor: number | string | null; variance_minor: number | string | null; close_notes: string | null; cashier_email: string | null; mine: boolean; detail: Detail };
const money = (v: number | string) => formatMoney(BigInt(v));
const when = (v: string) => new Date(v).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });

export default async function RegistersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  if (!ws.can(["pos.sell", "reports.read"])) return <main className="workspace workspace-panel"><p role="alert" className="error">You do not have access to registers.</p></main>;
  const { client, organizationId } = ws;
  const canSell = ws.can("pos.sell");
  const f = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const [branches, res] = await Promise.all([
    accessibleBranches(client, organizationId),
    client.rpc("register_overview", { p_organization_id: organizationId, p_branch_id: null, p_status: null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE }),
  ]);
  if (res.error) throw new Error("Unable to load registers");
  const { items, hasNextPage } = getPageWindow((res.data ?? []) as Session[]);
  const openBranchIds = new Set(items.filter(s => s.status === "open" && s.mine).map(s => s.branch_id));
  const openable = branches.filter(b => !openBranchIds.has(b.id));
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Landmark} title="Register sessions" description="Open a drawer with a starting float, record cash in and out, and close it against the counted cash." />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    {canSell && !!openable.length && <section className="setup-card"><h2>Open a register</h2>
      <form action={openRegister} className="search-bar"><input type="hidden" name="requestKey" value={randomUUID()} />
        <label>Branch<select name="branchId" required>{openable.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label>Opening cash (PKR)<input name="float" required inputMode="decimal" defaultValue="0" pattern="[0-9,]+(\.[0-9]{1,2})?" /></label>
        <button className="button">Open register</button></form></section>}
    {items.map(s => <section key={s.id} className="setup-card">
      <h2>{s.branch_name} · {s.status === "open" ? "Open" : "Closed"}{!s.mine && s.cashier_email ? ` · ${s.cashier_email}` : ""}</h2>
      <p className="muted">Opened {when(s.opened_at)}{s.closed_at ? ` · closed ${when(s.closed_at)}` : ""}</p>
      <div className="table-wrap"><table><tbody>
        <tr><th>Opening cash</th><td>{money(s.detail.opening_float_minor)}</td></tr>
        <tr><th>Cash sales</th><td>{money(s.detail.cash_sales_minor)}</td></tr>
        <tr><th>Cash refunds</th><td>{money(s.detail.cash_refunds_minor)}</td></tr>
        <tr><th>Cash in / out</th><td>{money(s.detail.cash_in_minor)} / {money(s.detail.cash_out_minor)}</td></tr>
        <tr><th>Expected in drawer</th><td><strong>{money(s.detail.expected_cash_minor)}</strong></td></tr>
        {s.status === "closed" && s.counted_cash_minor !== null && s.variance_minor !== null && <>
          <tr><th>Counted</th><td>{money(s.counted_cash_minor)}</td></tr>
          <tr><th>Difference</th><td>{Number(s.variance_minor) === 0 ? "None" : `${Number(s.variance_minor) > 0 ? "Surplus" : "Shortage"} ${money(Math.abs(Number(s.variance_minor)))}`}</td></tr></>}
      </tbody></table></div>
      {s.close_notes && <p className="muted">Notes: {s.close_notes}</p>}
      {s.status === "open" && s.mine && <>
        <form action={cashMovement} className="search-bar"><input type="hidden" name="sessionId" value={s.id} /><input type="hidden" name="requestKey" value={randomUUID()} />
          <label>Type<select name="kind"><option value="cash_in">Cash in</option><option value="cash_out">Cash out</option></select></label>
          <label>Amount (PKR)<input name="amount" required inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" /></label>
          <label>Reason<input name="reason" required minLength={3} maxLength={200} /></label><button className="button secondary">Record</button></form>
      </>}
      {s.status === "open" && (s.mine || ws.can("sales.refund")) && <form action={closeRegister} className="search-bar"><input type="hidden" name="sessionId" value={s.id} />
        <label>Counted cash (PKR)<input name="counted" required inputMode="decimal" pattern="[0-9,]+(\.[0-9]{1,2})?" /></label>
        <label>Notes<input name="notes" maxLength={500} /></label><button className="button">Close register</button></form>}
    </section>)}
    {!items.length && <p className="empty-state">No register sessions yet.</p>}
    <nav className="pagination" aria-label="Register pages">{page > 1 && <Link href={`?page=${page - 1}`}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={`?page=${page + 1}`}>Next →</Link>}</nav>
  </main>;
}
