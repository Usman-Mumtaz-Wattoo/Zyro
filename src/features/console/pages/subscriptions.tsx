import Link from "next/link";
import { Download, Layers, PlayCircle, Search } from "lucide-react";
import { filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, labelFor, money, shortId, title } from "../format";
import { ActionButton, AutoSubmitSelect, RowMenu } from "../client";
import { Badge, Card, Cell, cx, EmptyState, ErrorState, href, Kpi, PageHeader, Pager, SortHeader, styles as s } from "../ui";
import { subscriptionMenu, type PlanOption } from "./dialogs";

type Row = { organization_id: string; business_name: string; plan_id: string; plan_name: string; plan_type: string; status: string; billing_interval: string; price_minor: number | null; currency: string;
  created_at: string; trial_start: string | null; trial_end: string | null; period_start: string | null; period_end: string | null; renewal_at: string | null; cancel_at_period_end: boolean;
  grace_until: string | null; pending_plan_name: string | null; pending_interval: string | null; payment_status: string };
type Summary = Record<"total" | "active" | "trialing" | "past_due" | "paused" | "cancelled" | "expired" | "suspended" | "renewing_soon", number>;
const BASE = "/platform-admin/subscriptions";

export async function SubscriptionsPage({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const status = param(sp, "status", ["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED", "CANCELLED", "EXPIRED", "SUSPENDED"]);
  const f = filters({ search: param(sp, "search"), status, plan_id: isUuid(param(sp, "plan")) ? param(sp, "plan") : undefined,
    interval: param(sp, "interval", ["FREE", "MONTHLY", "YEARLY"]), payment_status: param(sp, "payment", ["PAID", "OPEN", "OVERDUE", "DRAFT", "NONE", "NOT_REQUIRED"]),
    renewing_days: param(sp, "renewing", ["7", "30"]) });
  const sort = param(sp, "sort", ["business", "amount", "renewal", "created_at"]) ?? "created_at";
  const [result, plans] = await Promise.all([
    read<Paged<Row> & { summary: Summary }>("platform_subscriptions", { p_filters: f, p_sort: sort, p_desc: sp.dir !== "asc", p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE }),
    read<PlanOption[]>("platform_plan_catalog"),
  ]);
  const sum = result.data?.summary;
  const metric = (label: string, key: keyof Summary, link: string, hint: string) => <Kpi key={key} label={label} hint={hint} value={sum ? count(sum[key]) : "—"} href={link}/>;
  const anyFilter = Object.keys(f).length > 0;
  return <>
    <PageHeader title="Subscriptions" description="Lifecycle management for every business subscription. History is preserved; paid periods start only from paid invoices."
      actions={<>
        <ActionButton intent="billing.run_cycle" icon={<PlayCircle size={15}/>}>Run billing cycle</ActionButton>
        <a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/subscriptions", sp, { page: null })}><Download size={15}/>Export CSV</a>
      </>}/>
    <div className={s.kpis}>
      {metric("Total", "total", BASE, "All subscriptions, one per business.")}
      {metric("Active", "active", `${BASE}?status=ACTIVE`, "Active paid and Free subscriptions.")}
      {metric("Trial", "trialing", `${BASE}?status=TRIALING`, "Businesses currently in a trial.")}
      {metric("Past due", "past_due", `${BASE}?status=PAST_DUE`, "Renewal not yet paid; access continues during the grace period.")}
      {metric("Paused", "paused", `${BASE}?status=PAUSED`, "Paused paid subscriptions.")}
      {metric("Cancelled", "cancelled", `${BASE}?status=CANCELLED`, "Cancelled subscriptions (history retained).")}
      {metric("Expired", "expired", `${BASE}?status=EXPIRED`, "Ended trials or periods without payment.")}
      {metric("Renewing in 7 days", "renewing_soon", `${BASE}?renewing=7`, "Active paid subscriptions whose period ends within 7 days.")}
    </div>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Business name or ID" maxLength={100} aria-label="Search subscriptions"/></div>
        <AutoSubmitSelect name="status" defaultValue={status ?? ""} aria-label="Status"><option value="">All statuses</option>{["ACTIVE", "TRIALING", "PAST_DUE", "PAUSED", "CANCELLED", "EXPIRED", "SUSPENDED"].map(x => <option key={x} value={x}>{labelFor(x)}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="plan" defaultValue={f.plan_id ?? ""} aria-label="Plan"><option value="">All plans</option>{(plans.data ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</AutoSubmitSelect>
        <AutoSubmitSelect name="interval" defaultValue={f.interval ?? ""} aria-label="Interval"><option value="">Any interval</option><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option><option value="FREE">Free</option></AutoSubmitSelect>
        <AutoSubmitSelect name="payment" defaultValue={f.payment_status ?? ""} aria-label="Payment"><option value="">Any payment status</option><option value="PAID">Paid</option><option value="OPEN">Open invoice</option><option value="OVERDUE">Overdue</option><option value="NONE">No invoice</option></AutoSubmitSelect>
        <AutoSubmitSelect name="renewing" defaultValue={f.renewing_days ?? ""} aria-label="Renewing"><option value="">Any renewal date</option><option value="7">Renewing in 7 days</option><option value="30">Renewing in 30 days</option></AutoSubmitSelect>
        <button className={cx(s.btn, s.secondary)}>Apply</button>
        {anyFilter && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<Layers size={18}/>} title={anyFilter ? "No subscriptions match" : "No subscriptions yet"} body="Subscriptions are created by trials, Free assignments, or paid activation invoices."/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Subscription</th><SortHeader label="Business" field="business" sp={sp} base={BASE} defaultDesc={false}/><th>Plan</th><SortHeader label="Amount" field="amount" sp={sp} base={BASE} right/>
            <th>Billing</th><SortHeader label="Start" field="created_at" sp={sp} base={BASE}/><th>Current period</th><SortHeader label="Next renewal" field="renewal" sp={sp} base={BASE} defaultDesc={false}/>
            <th>Status</th><th>Payment</th><th aria-label="Actions"/></tr></thead>
          <tbody>{result.data.rows.map(r => <tr key={r.organization_id}>
            <td><Link href={`${BASE}/${r.organization_id}`} className={s.mono}>{shortId(r.organization_id)}</Link></td>
            <td><Cell title={r.business_name} href={`/platform-admin/businesses/${r.organization_id}`}/></td>
            <td><Cell title={r.plan_name} sub={r.pending_plan_name ? `→ ${r.pending_plan_name} pending` : r.cancel_at_period_end && r.status === "ACTIVE" ? "Cancels at period end" : undefined}/></td>
            <td className={cx(s.right, s.tabular)}>{r.billing_interval === "FREE" ? "Free" : money(r.price_minor, r.currency)}</td>
            <td>{title(r.billing_interval)}</td><td>{date(r.created_at)}</td>
            <td>{r.period_start ? `${date(r.period_start)} – ${date(r.period_end)}` : r.trial_end ? `Trial to ${date(r.trial_end)}` : "—"}</td>
            <td>{r.billing_interval === "FREE" ? <span className={s.muted}>—</span> : r.status === "TRIALING" ? date(r.trial_end) : date(r.renewal_at ?? r.period_end)}</td>
            <td><Badge status={r.status}/></td><td><Badge status={r.payment_status} plain/></td>
            <td className={s.right}><RowMenu items={[{ kind: "link", label: "View details", href: `${BASE}/${r.organization_id}` }, ...subscriptionMenu({ id: r.organization_id, name: r.business_name }, { ...r, pending_plan_id: r.pending_plan_name }, plans.data ?? [])]}/></td>
          </tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
  </>;
}
