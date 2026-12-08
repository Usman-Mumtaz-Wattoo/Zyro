import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { Clock } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PAGE_SIZE, getPageWindow } from "@/lib/page-window";
import { parseSaleDateRange } from "@/features/sales/date-filters";
import { PageHeader } from "@/components/ui/page";
import { clockIn, clockOut, closeShift } from "@/features/attendance/actions";

type Shift = { id: string; email: string; branch_name: string; clock_in: string; clock_out: string | null; close_reason: string | null; minutes: number | null };
const when = (v: string) => new Date(v).toLocaleString("en-PK", { timeZone: "Asia/Karachi" });
const hours = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;

export default async function AttendancePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ws = await requireWorkspace();
  const { client, organizationId, user } = ws;
  const f = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(f.page ?? "1", 10) || 1));
  const branches = await accessibleBranches(client, organizationId);
  const branch = branches.some(b => b.id === f.branch) ? f.branch! : "";
  const { from, to, invalidDate, invalidOrder } = parseSaleDateRange(f.from, f.to);
  const okRange = !invalidDate && !invalidOrder;
  const { data, error } = okRange ? await client.rpc("attendance_report", { p_organization_id: organizationId, p_branch_id: branch || null, p_from: from || null, p_to: to || null, p_limit: PAGE_SIZE + 1, p_offset: (page - 1) * PAGE_SIZE }) : { data: null, error: null };
  if (error) throw new Error("Unable to load attendance");
  const { items, hasNextPage } = getPageWindow((data ?? []) as Shift[]);
  const { data: mine, error: shiftError } = await client.from("attendance_records").select("id,clock_in,branch_id").eq("organization_id", organizationId).eq("user_id", user.id).is("clock_out", null).maybeSingle();
  const canClose = ws.can("staff.write");
  const link = (n: number) => `?${new URLSearchParams({ page: String(n), branch, from: from ?? "", to: to ?? "" })}`;
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    <PageHeader icon={Clock} title="Attendance" description="Clock in and out, and review shift hours." />
    {f.error && <p role="alert" className="error">{f.error}</p>}{f.ok && <p role="status">{f.ok}</p>}
    <section className="setup-card">
      {shiftError ? <p role="alert" className="error">Unable to check your current shift. Refresh before clocking in or out.</p> : mine ? <><h2>You are clocked in</h2><p className="muted">Since {when(mine.clock_in)}</p><form action={clockOut}><button className="button">Clock out</button></form></>
        : <><h2>Clock in</h2><form action={clockIn} className="search-bar"><input type="hidden" name="requestKey" value={randomUUID()} />
            <label>Branch<select name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label><button className="button">Clock in</button></form></>}
    </section>
    <form className="search-bar">
      <label>Branch<select name="branch" defaultValue={branch}><option value="">All</option>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>From<input type="date" name="from" defaultValue={from} /></label><label>To<input type="date" name="to" defaultValue={to} /></label><button className="button">Filter</button>
    </form>
    {!okRange && <p role="alert" className="error">Enter valid dates, with the start on or before the end.</p>}
    {okRange && <>
    <div className="table-wrap"><table><thead><tr><th>Team member</th><th>Branch</th><th>In</th><th>Out</th><th>Hours</th>{canClose && <th>Close</th>}</tr></thead><tbody>
      {items.map(s => <tr key={s.id}><td>{s.email}</td><td>{s.branch_name}</td><td>{when(s.clock_in)}</td>
        <td>{s.clock_out ? when(s.clock_out) : "Still clocked in"}{s.close_reason && <><br /><small className="muted">Closed by owner: {s.close_reason}</small></>}</td>
        <td>{s.minutes === null ? "-" : hours(s.minutes)}</td>
        {canClose && <td>{!s.clock_out && <form action={closeShift} className="header-actions"><input type="hidden" name="recordId" value={s.id} /><input name="reason" required minLength={3} maxLength={240} placeholder="Reason" aria-label="Reason for closing shift" /><button className="button secondary">Close now</button></form>}</td>}</tr>)}
    </tbody></table>{!items.length && <p className="empty-state">No shifts recorded yet.</p>}</div>
    <nav className="pagination" aria-label="Attendance pages">{page > 1 && <Link href={link(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={link(page + 1)}>Next →</Link>}</nav>
    </>}
  </main>;
}
