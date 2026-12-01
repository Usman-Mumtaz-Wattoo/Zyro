import Link from "next/link";
import { Activity, Download, Search } from "lucide-react";
import { dateParam, filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, eventLabel, shortId, title } from "../format";
import { AutoSubmitSelect } from "../client";
import { Badge, Card, cx, EmptyState, ErrorState, href, Kpi, PageHeader, Pager, styles as s } from "../ui";

type Row = { source: string; event_id: string; event: string; actor_id: string | null; actor_email: string | null; organization_id: string | null; organization_name: string | null;
  resource_type: string | null; reference: string | null; created_at: string; severity: string; reason: string | null; ip_address: string | null; user_agent: string | null; details: Record<string, unknown> | null };
type Summary = { total: number; today: number; admin_actions: number; auth_events: number; failed_security: number; critical: number };
const BASE = "/platform-admin/audit-logs";
const sev: Record<string, "gray" | "blue" | "amber" | "red"> = { info: "gray", notice: "blue", warning: "amber", critical: "red" };
const sourceLabel: Record<string, string> = { platform: "Platform", subscription: "Subscription", workspace: "Business", payment_report: "Payment report", auth: "Authentication" };

function Diff({ details }: { details: Record<string, unknown> }) {
  const prev = details.previous as Record<string, unknown> | null | undefined; const curr = details.current as Record<string, unknown> | null | undefined;
  if (prev && curr && typeof prev === "object" && typeof curr === "object") {
    const keys = [...new Set([...Object.keys(prev), ...Object.keys(curr)])].filter(k => JSON.stringify(prev[k]) !== JSON.stringify(curr[k]));
    if (keys.length) return <table className={s.table} style={{ fontSize: 12 }}><thead><tr><th>Field</th><th>Previous value</th><th>New value</th></tr></thead>
      <tbody>{keys.map(k => <tr key={k}><td>{k}</td><td className={s.mono}>{JSON.stringify(prev[k] ?? null)}</td><td className={s.mono}>{JSON.stringify(curr[k] ?? null)}</td></tr>)}</tbody></table>;
  }
  return <pre className={s.mono} style={{ margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere", background: "var(--c-subtle)", padding: 10, borderRadius: 6 }}>{JSON.stringify(details, null, 2)}</pre>;
}

export async function AuditPage({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const f = filters({ search: param(sp, "search"), source: param(sp, "source", ["platform", "subscription", "workspace", "payment_report", "auth"]),
    severity: param(sp, "severity", ["info", "notice", "warning", "critical"]), category: param(sp, "category", ["auth", "financial", "admin", "security"]),
    resource_type: param(sp, "resource")?.match(/^[a-z_]{2,30}$/) ? param(sp, "resource") : undefined,
    actor_id: isUuid(param(sp, "actor")) ? param(sp, "actor") : undefined, organization_id: isUuid(param(sp, "organization")) ? param(sp, "organization") : undefined,
    event_id: param(sp, "event")?.match(/^\d{1,18}$/) ? param(sp, "event") : undefined, from: dateParam(sp, "from"), to: dateParam(sp, "to") });
  const result = await read<Paged<Row> & { summary: Summary }>("platform_audit", { p_filters: f, p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE });
  const sum = result.data?.summary; const anyFilter = Object.keys(f).length > 0;
  const cat = (c: string) => href(BASE, {}, { category: c });
  return <>
    <PageHeader title="Audit Logs" description="Append-only record of platform administration, subscriptions, payments, business operations and authentication. Events are written server-side and cannot be edited or deleted."
      actions={<a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/audit", sp, { page: null })}><Download size={15}/>Export CSV</a>}/>
    <div className={s.kpis}>
      <Kpi label="Total events" value={sum ? count(sum.total) : "—"} hint="All sources; authentication events cover the last 90 days." href={BASE}/>
      <Kpi label="Today" value={sum ? count(sum.today) : "—"} hint="Since midnight Pakistan time."/>
      <Kpi label="Administrator actions" value={sum ? count(sum.admin_actions) : "—"} hint="Changes made by platform administrators." href={cat("admin")}/>
      <Kpi label="Authentication events" value={sum ? count(sum.auth_events) : "—"} hint="Supabase Auth sign-ins plus console session events." href={cat("auth")}/>
      <Kpi label="Failed security events" value={sum ? count(sum.failed_security) : "—"} hint="Unauthorized access attempts and gateway signature/amount failures." href={cat("security")}/>
      <Kpi label="Critical" value={sum ? count(sum.critical) : "—"} hint="Critical-severity events such as administrator role changes." href={href(BASE, {}, { severity: "critical" })}/>
    </div>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Action, business, actor email, IP or ID" maxLength={100} aria-label="Search audit log"/></div>
        <AutoSubmitSelect name="category" defaultValue={f.category ?? ""} aria-label="Category"><option value="">All categories</option><option value="admin">Administrator actions</option><option value="financial">Financial</option><option value="auth">Authentication</option><option value="security">Security (warning+)</option></AutoSubmitSelect>
        <AutoSubmitSelect name="source" defaultValue={f.source ?? ""} aria-label="Source"><option value="">All sources</option>{Object.entries(sourceLabel).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="severity" defaultValue={f.severity ?? ""} aria-label="Severity"><option value="">Any severity</option><option value="info">Info</option><option value="notice">Notice</option><option value="warning">Warning</option><option value="critical">Critical</option></AutoSubmitSelect>
        <AutoSubmitSelect name="resource" defaultValue={f.resource_type ?? ""} aria-label="Resource"><option value="">Any resource</option>{["business", "user", "subscription", "invoice", "payment", "plan", "coupon", "settings", "session", "admin", "authentication"].map(x => <option key={x} value={x}>{title(x)}</option>)}</AutoSubmitSelect>
        <input className={s.input} type="date" name="from" defaultValue={f.from} aria-label="From"/><input className={s.input} type="date" name="to" defaultValue={f.to} aria-label="To"/>
        {f.organization_id && <input type="hidden" name="organization" value={f.organization_id}/>}{f.actor_id && <input type="hidden" name="actor" value={f.actor_id}/>}
        <button className={cx(s.btn, s.secondary)}>Apply</button>{anyFilter && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<Activity size={18}/>} title={anyFilter ? "No events match" : "No events recorded"}/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Event ID</th><th>Timestamp</th><th>Actor</th><th>Action</th><th>Resource</th><th>Business</th><th>IP address</th><th>Severity</th><th>Details</th></tr></thead>
          <tbody>{result.data.rows.map(e => <tr key={`${e.source}-${e.event_id}`} style={{ verticalAlign: "top" }}>
            <td><span className={s.mono}>{e.source === "platform" ? `#${e.event_id}` : shortId(e.event_id)}</span><div className={s.faint} style={{ fontSize: 11 }}>{sourceLabel[e.source] ?? e.source}</div></td>
            <td>{date(e.created_at, true)}</td>
            <td>{e.actor_id ? <Link href={href(BASE, {}, { actor: e.actor_id })}>{e.actor_email ?? shortId(e.actor_id)}</Link> : <span className={s.muted}>System</span>}</td>
            <td className={s.wrap}><strong style={{ fontWeight: 550 }}>{eventLabel(e.event)}</strong>{e.reason && <div className={s.muted} style={{ fontSize: 12 }}>Reason: {e.reason}</div>}</td>
            <td>{title(e.resource_type)}{e.reference && <div className={s.mono} style={{ fontSize: 11 }}>{shortId(e.reference)}</div>}</td>
            <td>{e.organization_id ? <Link href={`/platform-admin/businesses/${e.organization_id}`}>{e.organization_name ?? shortId(e.organization_id)}</Link> : <span className={s.muted}>Platform</span>}</td>
            <td className={s.mono}>{e.ip_address ?? "—"}</td>
            <td><Badge tone={sev[e.severity] ?? "gray"} label={title(e.severity)}/></td>
            <td>{(e.details && Object.keys(e.details).length > 0) || e.user_agent ? <details style={{ maxWidth: 460 }}><summary style={{ cursor: "pointer", color: "var(--c-accent-text)", fontSize: 12.5 }}>View</summary>
              <div style={{ display: "grid", gap: 8, marginTop: 8, whiteSpace: "normal" }}>{e.details && Object.keys(e.details).length > 0 && <Diff details={e.details}/>}
                {e.user_agent && <span className={s.help}>User agent: {e.user_agent}</span>}</div></details> : <span className={s.faint}>—</span>}</td>
          </tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
    <p className={s.help}>Passwords, tokens, MFA secrets and card data are never written to audit records. Retention: platform events are kept indefinitely; Supabase Auth events follow the Auth log retention of your project.</p>
  </>;
}
