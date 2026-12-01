import Link from "next/link";
import { Activity, AlertTriangle, ArrowRight, BadgeAlert, CalendarClock, CircleDollarSign, CreditCard, FileWarning, PlugZap, ShieldAlert, Tags, Timer } from "lucide-react";
import { read, type Params } from "../data";
import { count, date, eventLabel, money, percent } from "../format";
import { bucketLabel, resolveRange } from "../range";
import { AreaChart, StackedBars } from "../client";
import { BarList, Callout, Card, cx, Delta, ErrorState, href, Kpi, PageHeader, Segmented, styles as s } from "../ui";
import { CopyRegistration } from "./overview-client";

type Kpi = { value: number | null; previous?: number | null };
type Overview = {
  currency: string; kpis: Record<"total_businesses" | "active_businesses" | "total_users" | "active_subscriptions" | "mrr" | "arr" | "active_trials" | "churn_rate", Kpi>;
  sparklines: { businesses: number[]; users: number[]; mrr: number[] };
  distribution: Record<string, number> | null;
  attention: Record<string, number | boolean>;
  recent: { event: string; created_at: string; organization_id: string | null; business_name: string | null; severity: string; reason: string | null }[];
  recent_businesses: { id: string; name: string; created_at: string }[];
};
type Bucket = { bucket: string; collected: number; refunds: number; invoiced: number; sandbox: number; mrr: number; new_businesses: number; suspended: number; archived: number; reactivated: number };

export async function OverviewPage({ sp }: { sp: Params }) {
  const range = resolveRange(sp, "30d");
  const [overview, series] = await Promise.all([
    read<Overview>("platform_overview", { p_currency: "PKR" }),
    read<Bucket[]>("platform_revenue_series", { p_from: range.from, p_to: range.to, p_bucket: range.bucket, p_currency: "PKR" }),
  ]);
  if (overview.error || !overview.data) return <><PageHeader title="Overview"/><Card><ErrorState message={overview.error ?? "Unavailable"} retryHref="/platform-admin"/></Card></>;
  const o = overview.data; const k = o.kpis; const cur = o.currency;
  const buckets = series.data ?? [];
  const labels = buckets.map(b => bucketLabel(b.bucket, range.bucket));
  const sandboxTotal = buckets.reduce((sum, b) => sum + Number(b.sandbox), 0);
  const att = o.attention;
  const alerts = [
    { n: Number(att.failed_payments), label: "failed payments in the last 7 days", href: "/platform-admin/payments?status=FAILED", icon: <CreditCard size={15}/> },
    { n: Number(att.overdue_invoices), label: "overdue invoices", href: "/platform-admin/invoices?status=OVERDUE", icon: <FileWarning size={15}/> },
    { n: Number(att.expiring_trials), label: "trials ending within 7 days", href: "/platform-admin/trial-configuration", icon: <Timer size={15}/> },
    { n: Number(att.past_due), label: "past-due subscriptions", href: "/platform-admin/subscriptions?status=PAST_DUE", icon: <CalendarClock size={15}/> },
    { n: Number(att.gateway_problems), label: "payment gateway problems (7 days)", href: "/platform-admin/payments?tab=gateway", icon: <PlugZap size={15}/> },
    { n: att.ingest_key_missing ? 1 : 0, label: "Payment ingest key is not registered", href: "/platform-admin/settings?tab=payments", icon: <PlugZap size={15}/>, flag: true },
    { n: Number(att.security_warnings), label: "security warnings (7 days)", href: "/platform-admin/audit-logs?category=security", icon: <ShieldAlert size={15}/> },
    { n: Number(att.drafts), label: "draft invoices awaiting review", href: "/platform-admin/invoices?status=DRAFT", icon: <BadgeAlert size={15}/> },
  ].filter(a => a.n > 0);
  const dist = Object.entries(o.distribution ?? {}).sort((a, b) => b[1] - a[1]);
  const rangeLink = (key: string) => href("/platform-admin", sp, { range: key, from: null, to: null });
  return <>
    <section className={s.hero}>
      <div><span className={s.kicker}>ZYRO · Control Center</span>
        <h1 className={s.heroTitle}>Your platform, <em>in sync.</em></h1>
        <p className={s.heroText}>Live health of every business, subscription and payment. Figures come from verified records; sandbox test payments are excluded from revenue.</p></div>
      <div className={s.heroActions}>
        <CopyRegistration/>
        <Link className={cx(s.btn, s.secondary)} href="/platform-admin/plans-and-pricing?new=1"><Tags size={15}/>Create plan</Link>
        <Link className={cx(s.btn, s.secondary)} href="/platform-admin/trial-configuration"><Timer size={15}/>Configure trial</Link>
        <Link className={cx(s.btn, s.secondary)} href="/platform-admin/payments?status=FAILED"><CreditCard size={15}/>Failed payments</Link>
        <Link className={cx(s.btn, s.secondary)} href="/platform-admin/audit-logs"><Activity size={15}/>Audit logs</Link>
      </div>
    </section>
    <div className={s.kpis}>
      <Kpi label="Total businesses" hint="All registered tenant businesses, including suspended and archived." value={count(k.total_businesses.value)}
        delta={<Delta current={k.total_businesses.value} previous={k.total_businesses.previous}/>} spark={o.sparklines.businesses} href="/platform-admin/businesses"/>
      <Kpi label="Active businesses" hint="Businesses not suspended or archived by the platform." value={count(k.active_businesses.value)}
        delta={<span className={cx(s.delta, s.deltaFlat)}>{count(Number(k.total_businesses.value) - Number(k.active_businesses.value))} suspended or archived</span>} href="/platform-admin/businesses?status=ACTIVE"/>
      <Kpi label="Total users" hint="All Supabase Auth accounts, including staff." value={count(k.total_users.value)}
        delta={<Delta current={k.total_users.value} previous={k.total_users.previous}/>} spark={o.sparklines.users} href="/platform-admin/users"/>
      <Kpi label="Active subscriptions" hint="Subscriptions with status Active or Past due (Free included). Trials are counted separately." value={count(k.active_subscriptions.value)}
        href="/platform-admin/subscriptions?status=ACTIVE"/>
      <Kpi label="MRR" hint="Monthly recurring revenue from active paid subscriptions at their recorded price (yearly ÷ 12). PKR only; other currencies are never summed." value={money(k.mrr.value, cur, { compact: true })}
        delta={<Delta current={k.mrr.value} previous={k.mrr.previous}/>} spark={o.sparklines.mrr} href="/platform-admin/revenue-analytics"/>
      <Kpi label="ARR" hint="Annual run-rate: MRR × 12." value={money(k.arr.value, cur, { compact: true })} delta={<Delta current={k.arr.value} previous={k.arr.previous}/>} href="/platform-admin/revenue-analytics"/>
      <Kpi label="Active trials" hint="Trials that have not yet ended." value={count(k.active_trials.value)} href="/platform-admin/trial-configuration"/>
      <Kpi label="Churn rate (30d)" hint="Paying customers lost in the last 30 days ÷ paying customers 30 days ago. Measured from the MRR ledger." value={percent(k.churn_rate.value, 2)}
        delta={<Delta current={k.churn_rate.value} previous={k.churn_rate.previous} invert suffix=" pts"/>} href="/platform-admin/revenue-analytics"/>
    </div>

    <Card title="Revenue" description={`${date(range.from)} – ${date(range.to)} · ${cur} · verified collections and issued invoices`}
      actions={<Segmented items={[["7d", "7 days"], ["30d", "30 days"], ["90d", "90 days"], ["12m", "12 months"]].map(([key, label]) => ({ href: rangeLink(key), label, active: range.key === key }))}/>}>
      {series.error ? <ErrorState message={series.error}/> : <AreaChart labels={labels} currency={cur} series={[
        { name: "Cash collected", color: "var(--c-chart-1)", values: buckets.map(b => Number(b.collected)) },
        { name: "Net collected", color: "var(--c-chart-3)", values: buckets.map(b => Number(b.collected) - Number(b.refunds)) },
        { name: "Refunds", color: "var(--c-chart-4)", values: buckets.map(b => Number(b.refunds)) },
        { name: "MRR", color: "var(--c-chart-2)", values: buckets.map(b => Number(b.mrr)), dashed: true },
      ]}/>}
      <form className={s.row} action="/platform-admin" method="get" style={{ marginTop: 12 }}>
        <input type="hidden" name="range" value="custom"/>
        <span className={s.muted} style={{ fontSize: 12 }}>Custom range</span>
        <input className={s.input} style={{ width: 150 }} type="date" name="from" defaultValue={range.from} aria-label="From"/>
        <input className={s.input} style={{ width: 150 }} type="date" name="to" defaultValue={range.to} aria-label="To"/>
        <button className={cx(s.btn, s.secondary, s.sm)}>Apply</button>
        {sandboxTotal > 0 && <span className={s.muted} style={{ fontSize: 12, marginLeft: "auto" }}>Sandbox test payments in range (excluded): {money(sandboxTotal, cur)}</span>}
      </form>
    </Card>

    <div className={s.split}>
      <Card title="Business growth" description="New registrations and platform status changes per period">
        {series.error ? <ErrorState message={series.error}/> : <>
          <StackedBars labels={labels} series={[
            { name: "New registrations", color: "var(--c-chart-1)", values: buckets.map(b => Number(b.new_businesses)) },
            { name: "Reactivated", color: "var(--c-chart-3)", values: buckets.map(b => Number(b.reactivated)) },
            { name: "Suspended", color: "var(--c-amber)", values: buckets.map(b => Number(b.suspended)) },
            { name: "Archived", color: "var(--c-chart-4)", values: buckets.map(b => Number(b.archived)) },
          ]}/>
          <p className={s.muted} style={{ margin: "10px 0 0", fontSize: 12.5 }}>Net growth in range: <strong className={s.tabular} style={{ color: "var(--c-text)" }}>
            {count(buckets.reduce((n, b) => n + Number(b.new_businesses) - Number(b.archived), 0))}</strong> (registrations − archived)</p>
        </>}
      </Card>
      <Card title="Subscription distribution" description="Every business counted once, by current state">
        <BarList items={dist.map(([label, n]) => ({ label, value: n, display: count(n) }))} empty="No businesses yet."/>
      </Card>
    </div>

    <div className={s.split}>
      <Card title="Recent activity" actions={<Link className={cx(s.btn, s.ghost, s.sm)} href="/platform-admin/audit-logs">View all<ArrowRight size={13}/></Link>} flush>
        {!o.recent.length && !o.recent_businesses.length ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>No platform activity recorded yet.</p> :
        <ul className={s.list}>
          {o.recent.map((e, i) => <li key={i} className={s.listItem}>
            <span className={s.row} style={{ gap: 10, flexWrap: "nowrap", minWidth: 0 }}>
              <span className={s.dot} style={{ background: e.severity === "critical" || e.severity === "warning" ? "var(--c-amber)" : "var(--c-accent)" }}/>
              <span className={s.cellMain} style={{ minWidth: 0 }}><strong style={{ fontWeight: 500 }}>{eventLabel(e.event)}</strong>
                <span>{e.organization_id ? <Link href={`/platform-admin/businesses/${e.organization_id}`}>{e.business_name ?? "Business"}</Link> : "Platform"}{e.reason ? ` · ${e.reason}` : ""}</span></span></span>
            <span className={s.faint} style={{ fontSize: 12, whiteSpace: "nowrap" }}>{date(e.created_at, true)}</span></li>)}
          {o.recent_businesses.slice(0, 3).map(b => <li key={b.id} className={s.listItem}>
            <span className={s.row} style={{ gap: 10 }}><span className={s.dot} style={{ background: "var(--c-green)" }}/>
              <span className={s.cellMain}><strong style={{ fontWeight: 500 }}>Business registered</strong><span><Link href={`/platform-admin/businesses/${b.id}`}>{b.name}</Link></span></span></span>
            <span className={s.faint} style={{ fontSize: 12 }}>{date(b.created_at, true)}</span></li>)}
        </ul>}
      </Card>
      <Card title="Needs attention" flush>
        {!alerts.length ? <div className={s.empty} style={{ padding: 30 }}><span className={s.emptyIcon}><CircleDollarSign size={18}/></span><h3>Nothing needs attention</h3><p>Failed payments, overdue invoices, expiring trials and security warnings will appear here.</p></div>
          : <ul className={s.list}>{alerts.map(a => <li key={a.label}><Link href={a.href} className={s.listItem}>
              <span className={s.row} style={{ gap: 10, flexWrap: "nowrap" }}><span style={{ color: "var(--c-amber)", display: "inline-flex" }}>{a.icon}</span>
                <span>{a.flag ? a.label : <><strong className={s.tabular}>{count(a.n)}</strong> {a.label}</>}</span></span><ArrowRight size={14} className={s.faint}/></Link></li>)}</ul>}
      </Card>
    </div>
    {att.ingest_key_missing === true && <Callout tone="warn" icon={<AlertTriangle size={15}/>}>Safepay sandbox results cannot be recorded until a server ingest key is registered in <Link href="/platform-admin/settings?tab=payments" style={{ textDecoration: "underline" }}>Settings → Payments</Link>.</Callout>}
  </>;
}
