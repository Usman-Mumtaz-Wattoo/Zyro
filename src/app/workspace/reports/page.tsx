import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { parseSaleDateRange } from "@/features/sales/date-filters";
import { PageHeader } from "@/components/ui/page";
import { runReport } from "@/features/reports/fetch";
import { GROUPS, cell, columnsFor, isGroup, type ReportRow } from "@/features/reports/model";

const isoDay = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Asia/Karachi" });

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId, can } = await requireWorkspace("reports.read");
  const canCosts = can("profits.view");
  const f = singleValueParams(await searchParams);
  const group = isGroup(f.group) && (f.group !== "profit" || canCosts) ? f.group : "day";
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const today = new Date(), monthAgo = new Date();
  monthAgo.setDate(monthAgo.getDate() - 29);
  const parsed = parseSaleDateRange(f.from || isoDay(monthAgo), f.to || isoDay(today));
  const ok = !parsed.invalidDate && !parsed.invalidOrder && parsed.from && parsed.to;
  let rows: ReportRow[] = [], failure: string | null = null;
  if (ok) {
    const { data, error } = await runReport(client, organizationId, group, branch || null, parsed.from as string, parsed.to as string);
    if (error) failure = error.code === "22023" ? error.message : "Unable to load the report.";
    else rows = (data ?? []) as ReportRow[];
  }
  const columns = columnsFor(group);
  const qs = (g: string) => new URLSearchParams({ group: g, branch, from: parsed.from ?? "", to: parsed.to ?? "" }).toString();
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={BarChart3} title="Reports" description="Completed sales for the period. Download as Excel, PDF or CSV."
      actions={ok && !failure ? <><Link className="button secondary" href={`/workspace/reports/export?${qs(group)}`}>CSV</Link><Link className="button secondary" href={`/workspace/reports/export?${qs(group)}&format=xlsx`}>Excel</Link><Link className="button secondary" href={`/workspace/reports/export?${qs(group)}&format=pdf`}>PDF</Link></> : undefined} />
    <nav className="header-actions" aria-label="Report type">{GROUPS.filter(([k]) => k !== "profit" || canCosts).map(([k, l]) => <Link key={k} className={k === group ? "button" : "button secondary"} href={`?${qs(k)}`}>{l}</Link>)}</nav>
    <form className="search-bar"><input type="hidden" name="group" value={group} />
      <label>Branch<select name="branch" defaultValue={branch}><option value="">All my branches</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>From<input type="date" name="from" defaultValue={parsed.from} /></label><label>To<input type="date" name="to" defaultValue={parsed.to} /></label>
      <button className="button">Run report</button></form>
    {parsed.invalidDate && <p role="alert" className="error">Enter valid calendar dates.</p>}
    {parsed.invalidOrder && <p role="alert" className="error">The start date must be on or before the end date.</p>}
    {failure && <p role="alert" className="error">{failure}</p>}
    {ok && !failure && <div className="table-wrap"><table><thead><tr>{columns.map(([, h]) => <th key={h}>{h}</th>)}</tr></thead><tbody>
      {rows.map((r, i) => <tr key={i}>{columns.map(([k]) => <td key={k}>{cell(r, k) || "-"}</td>)}</tr>)}
    </tbody></table>{!rows.length && <p className="empty-state">No completed sales in this period.</p>}</div>}
  </main>;
}
