import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { ScrollText } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { pakistanDayAfterStart, pakistanDayStart, parseSaleDateRange } from "@/features/sales/date-filters";
import { PageHeader } from "@/components/ui/page";
import { actionLabel, summarizeChange, type AuditEvent } from "@/features/audit/format";

const AREAS = [["", "All activity"], ["sale.", "Sales"], ["staff.", "Team"], ["role.", "Roles"], ["product.", "Products"], ["inventory.", "Inventory"], ["supplier.", "Suppliers"], ["customer.", "Customers"], ["tax.", "Tax"]] as const;

export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("audit.read");
  const filters = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(filters.page ?? "1", 10) || 1));
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(filters.from, filters.to);
  const okRange = !invalidDate && !invalidOrder;
  const area = AREAS.some(([value]) => value === filters.area) ? filters.area ?? "" : "";
  const { data, error } = okRange ? await client.rpc("audit_events", {
    p_organization_id: organizationId, p_action: area || null,
    p_from: from ? pakistanDayStart(from) : null, p_to: to ? pakistanDayAfterStart(to) : null,
    p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE,
  }) : { data: null, error: null };
  if (error) throw new Error("Unable to load activity");
  const { items, hasNextPage } = getPageWindow((data ?? []) as AuditEvent[]);
  const query = (target: number) => `?${new URLSearchParams({ page: String(target), from, to, area })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={ScrollText} title="Activity & audit logs" description="A permanent, read-only record of important actions in your business." />
    <form className="search-bar">
      <label>Area<select name="area" defaultValue={area}>{AREAS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>From<input type="date" name="from" defaultValue={from} /></label>
      <label>To<input type="date" name="to" defaultValue={to} /></label>
      <button className="button">Filter</button>{(filters.from || filters.to || area) && <Link href="/workspace/audit">Clear filters</Link>}
    </form>
    {invalidDate && <p role="alert" className="error">Enter valid calendar dates for the filter.</p>}
    {invalidOrder && <p role="alert" className="error">The start date must be on or before the end date.</p>}
    {okRange && <>
    <div className="table-wrap"><table><thead><tr><th>When (PKT)</th><th>Who</th><th>Action</th><th>Record</th><th>Branch</th><th>Change</th></tr></thead><tbody>
      {items.map(e => <tr key={e.id}>
        <td>{new Date(e.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</td>
        <td>{e.actor_email ?? "Unknown"}{e.actor_role && <><br /><small className="muted">{e.actor_role.replace(/_/g, " ")}</small></>}</td>
        <td>{actionLabel(e.action)}</td>
        <td>{e.entity_ref ?? e.entity_type ?? "-"}</td>
        <td>{e.branch_name ?? "-"}</td>
        <td>{summarizeChange(e) ?? "-"}</td>
      </tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No activity matches these filters.</p>}</div>
    <nav className="pagination" aria-label="Activity pages">{page > 1 && <Link href={query(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={query(page + 1)}>Next →</Link>}</nav>
    </>}
  </main>;
}
