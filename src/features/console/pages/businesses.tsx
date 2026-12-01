import Link from "next/link";
import { notFound } from "next/navigation";
import { Archive, Ban, Building2, Download, Eye, Mail, NotebookPen, Pencil, RotateCcw, Search } from "lucide-react";
import { dateParam, filters, isUuid, PAGE_SIZE, pageParam, param, read, type Paged, type Params } from "../data";
import { count, date, eventLabel, initials, labelFor, money, shortId, title } from "../format";
import { AutoSubmitSelect, CopyButton, RowMenu, ActionDialog, type MenuItem } from "../client";
import { Badge, Callout, Card, Cell, cx, DL, EmptyState, ErrorState, href, Meter, PageHeader, Pager, SortHeader, Tabs, TestTag, styles as s } from "../ui";
import { businessProfileDialog, businessStatusDialog, noteDialog, subscriptionMenu, type PlanOption } from "./dialogs";

type Row = { id: string; name: string; currency: string; created_at: string; owner_id: string; owner_email: string | null; platform_status: string; country: string | null;
  subscription_status: string | null; billing_interval: string | null; plan_name: string | null; trial_end: string | null; branches: number; users: number };
const BASE = "/platform-admin/businesses";

export function businessMenu(b: { id: string; name: string; platform_status: string; owner_email?: string | null }, extra: MenuItem[] = []): MenuItem[] {
  const org = { id: b.id, name: b.name };
  return [
    { kind: "link", label: "View business", href: `${BASE}/${b.id}`, icon: <Eye size={15}/> },
    { kind: "link", label: "Manage subscription", href: `${BASE}/${b.id}?tab=subscription`, icon: <Pencil size={15}/> },
    ...extra,
    { kind: "dialog", label: "Add internal note", icon: <NotebookPen size={15}/>, dialog: noteDialog(org) },
    ...(b.owner_email ? [{ kind: "link" as const, label: "Email owner", href: `mailto:${b.owner_email}?subject=${encodeURIComponent(`Your ZYRO account — ${b.name}`)}`, icon: <Mail size={15}/> }] : []),
    { kind: "separator" },
    ...(b.platform_status === "ACTIVE"
      ? [{ kind: "dialog" as const, label: "Suspend business", icon: <Ban size={15}/>, danger: true, dialog: businessStatusDialog(org, "SUSPENDED") },
         { kind: "dialog" as const, label: "Archive business", icon: <Archive size={15}/>, danger: true, dialog: businessStatusDialog(org, "ARCHIVED") }]
      : [{ kind: "dialog" as const, label: "Reactivate business", icon: <RotateCcw size={15}/>, dialog: businessStatusDialog(org, "ACTIVE") }]),
  ];
}

export async function BusinessesPage({ sp }: { sp: Params }) {
  const page = pageParam(sp);
  const f = filters({ search: param(sp, "search"), status: param(sp, "status", ["ACTIVE", "SUSPENDED", "ARCHIVED"]), billing: param(sp, "billing", ["TRIAL", "PAID", "FREE", "NONE"]),
    plan_id: isUuid(param(sp, "plan")) ? param(sp, "plan") : undefined, from: dateParam(sp, "from"), to: dateParam(sp, "to"),
    country: param(sp, "country")?.match(/^[A-Za-z]{2}$/) ? param(sp, "country") : undefined, currency: param(sp, "currency")?.match(/^[A-Za-z]{3}$/) ? param(sp, "currency") : undefined });
  const sort = param(sp, "sort", ["name", "created_at", "branches", "users", "plan"]) ?? "created_at";
  const [result, plans] = await Promise.all([
    read<Paged<Row>>("platform_businesses", { p_filters: f, p_sort: sort, p_desc: sp.dir !== "asc", p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE }),
    read<PlanOption[]>("platform_plan_catalog"),
  ]);
  const anyFilter = Object.keys(f).length > 0;
  return <>
    <PageHeader title="Businesses" description="Every tenant organization on ZYRO with its owner, plan, usage and platform status."
      actions={<a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/businesses", sp, { page: null })}><Download size={15}/>Export CSV</a>}/>
    <Card flush>
      <form className={s.toolbar} action={BASE} method="get">
        <div className={s.searchBox}><Search size={15}/><input className={s.input} type="search" name="search" defaultValue={f.search} placeholder="Name, business ID or owner email" maxLength={100} aria-label="Search businesses"/></div>
        <AutoSubmitSelect name="status" defaultValue={f.status ?? ""} aria-label="Status"><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option><option value="ARCHIVED">Archived</option></AutoSubmitSelect>
        <AutoSubmitSelect name="billing" defaultValue={f.billing ?? ""} aria-label="Billing"><option value="">Trial & paid</option><option value="TRIAL">Trial</option><option value="PAID">Paid</option><option value="FREE">Free</option><option value="NONE">No subscription</option></AutoSubmitSelect>
        <AutoSubmitSelect name="plan" defaultValue={f.plan_id ?? ""} aria-label="Plan"><option value="">All plans</option>{(plans.data ?? []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</AutoSubmitSelect>
        <input className={s.input} type="date" name="from" defaultValue={f.from} aria-label="Registered from" title="Registered from"/>
        <input className={s.input} type="date" name="to" defaultValue={f.to} aria-label="Registered to" title="Registered to"/>
        <input className={s.input} name="country" defaultValue={f.country} placeholder="Country (PK)" maxLength={2} style={{ minWidth: 0, width: 110 }} aria-label="Country"/>
        <button className={cx(s.btn, s.secondary)}>Apply</button>
        {anyFilter && <Link className={cx(s.btn, s.ghost)} href={BASE}>Clear</Link>}
      </form>
      {result.error ? <ErrorState message={result.error} retryHref={BASE}/> : !result.data?.rows.length
        ? <EmptyState icon={<Building2 size={18}/>} title={anyFilter ? "No businesses match these filters" : "No businesses yet"} body={anyFilter ? "Try clearing a filter or searching by owner email." : "Businesses appear here as soon as an owner completes registration."}/>
        : <><div className={s.tableWrap}><table className={s.table}>
          <thead><tr><SortHeader label="Business" field="name" sp={sp} base={BASE} defaultDesc={false}/><th>Owner</th><SortHeader label="Plan" field="plan" sp={sp} base={BASE} defaultDesc={false}/>
            <SortHeader label="Branches" field="branches" sp={sp} base={BASE} right/><SortHeader label="Users" field="users" sp={sp} base={BASE} right/>
            <SortHeader label="Registered" field="created_at" sp={sp} base={BASE}/><th>Subscription</th><th>Status</th><th aria-label="Actions"/></tr></thead>
          <tbody>{result.data.rows.map(b => <tr key={b.id}>
            <td><span className={s.withAvatar}><span className={s.avatar}>{initials(b.name)}</span><Cell title={b.name} sub={<span className={s.mono}>{shortId(b.id)}</span>} href={`${BASE}/${b.id}`}/></span></td>
            <td>{b.owner_email ? <Link href={`/platform-admin/users/${b.owner_id}`}>{b.owner_email}</Link> : <span className={s.muted}>—</span>}</td>
            <td>{b.plan_name ?? <span className={s.muted}>None</span>}{b.billing_interval && b.billing_interval !== "FREE" && <span className={s.muted}> · {title(b.billing_interval)}</span>}</td>
            <td className={cx(s.right, s.tabular)}>{count(b.branches)}</td><td className={cx(s.right, s.tabular)}>{count(b.users)}</td>
            <td>{date(b.created_at)}</td>
            <td>{b.subscription_status ? <Badge status={b.subscription_status}/> : <Badge tone="gray" label="Not enrolled"/>}</td>
            <td><Badge status={b.platform_status}/></td>
            <td className={s.right}><RowMenu items={businessMenu(b)}/></td>
          </tr>)}</tbody></table></div>
          <Pager total={result.data.total} page={page} pageSize={PAGE_SIZE} sp={sp} base={BASE}/></>}
    </Card>
  </>;
}

type Detail = {
  business: { id: string; name: string; currency: string; created_at: string; owner_id: string; owner_email: string | null };
  status: { status: string; reason?: string | null; changed_at?: string };
  profile: Record<string, string | null> | null;
  subscription: (Record<string, string | null | boolean | number> & { status: string; billing_interval: string; plan: { id: string; name: string; plan_type: string; currency: string } | null;
    pending_plan_name: string | null; coupon: { code: string; kind: string; percent_bps: number | null; amount_minor: number | null; remaining_cycles: number | null } | null;
    trial_extensions: { previous_end: string; new_end: string; days: number; reason: string; created_at: string }[] }) | null;
  subscription_history: { event: string; previous_status: string | null; status: string; created_at: string }[];
  usage: { branches: number; staff: number; products: number; monthly_invoices: number; limits: Record<string, { enabled: boolean; limit: number | null }> };
  branches: { id: string; name: string; active: boolean; created_at: string }[];
  members: { user_id: string; email: string; role: string; active: boolean; joined_at: string; last_sign_in_at: string | null; branches: string[] }[];
  invoices: { id: string; number: string | null; status: string; kind: string; test_mode: boolean; total_minor: number; amount_paid_minor: number; amount_credited_minor: number; currency: string; issue_date: string | null; due_date: string | null; created_at: string }[];
  payments: { id: string; status: string; gateway: string; environment: string; method: string; amount_minor: number; refunded_minor: number; currency: string; created_at: string; invoice_id: string }[];
  outstanding: Record<string, number>;
  activity: { source: string; event: string; created_at: string; actor_id: string | null; reason: string | null; severity: string }[];
  notes: { id: string; body: string; created_at: string; author_email: string | null }[];
};
const TABS = ["general", "subscription", "usage", "users", "payments", "activity", "notes"] as const;

export async function BusinessDetailPage({ id, sp, basePath = BASE }: { id: string; sp: Params; basePath?: string }) {
  if (!isUuid(id)) notFound();
  const [detail, plans] = await Promise.all([read<Detail>("platform_business_detail", { p_org: id }), read<PlanOption[]>("platform_plan_catalog")]);
  if (detail.error) return <><PageHeader title="Business"/><Card><ErrorState message={detail.error}/></Card></>;
  if (!detail.data) notFound();
  const d = detail.data; const b = d.business; const sub = d.subscription; const org = { id: b.id, name: b.name };
  const tab = param(sp, "tab", TABS) ?? (basePath.includes("subscriptions") ? "subscription" : "general");
  const tabHref = (t: string) => `${basePath}/${id}?tab=${t}`;
  const outstanding = Object.entries(d.outstanding ?? {});
  return <>
    <PageHeader title={b.name} description={<span className={s.row}><span className={s.mono}>{b.id}</span><CopyButton value={b.id} label="Copy business ID"/></span>}
      actions={<>
        {d.status.status === "ACTIVE" ? <ActionDialog {...businessStatusDialog(org, "SUSPENDED")} trigger={{ label: "Suspend", variant: "dangerOutline", icon: <Ban size={15}/> }}/>
          : <ActionDialog {...businessStatusDialog(org, "ACTIVE")} trigger={{ label: "Reactivate", variant: "primary", icon: <RotateCcw size={15}/> }}/>}
        <ActionDialog {...businessProfileDialog(org, d.profile)} trigger={{ label: "Edit details", icon: <Pencil size={15}/> }}/>
        <RowMenu label="More actions" items={businessMenu({ ...b, platform_status: d.status.status }).filter(i => i.kind !== "link" || !i.href.startsWith(BASE))}/>
      </>}>
      <div className={s.row} style={{ marginTop: 10 }}>
        <Badge status={d.status.status} label={`Business · ${labelFor(d.status.status)}`}/>
        {sub ? <Badge status={sub.status} label={`${sub.plan?.name ?? "Plan"} · ${labelFor(sub.status)}`}/> : <Badge tone="gray" label="No subscription"/>}
        <span className={s.muted} style={{ fontSize: 12.5 }}>Registered {date(b.created_at)}</span>
      </div>
    </PageHeader>
    {d.status.status !== "ACTIVE" && <Callout tone="warn">This business is <strong>{labelFor(d.status.status).toLowerCase()}</strong>{d.status.reason ? ` — ${d.status.reason}` : ""}. Members can view history but cannot sell or edit. Data is preserved.</Callout>}
    <Tabs items={[["general", "General"], ["subscription", "Subscription"], ["usage", "Usage"], ["users", "Users"], ["payments", "Payments"], ["activity", "Activity"], ["notes", "Notes"]]
      .map(([key, label]) => ({ href: tabHref(key), label, active: tab === key, count: key === "users" ? d.members.length : key === "notes" ? d.notes.length : undefined }))}/>

    {tab === "general" && <div className={s.split}>
      <Card title="Business profile"><DL items={[
        ["Business name", b.name], ["Business ID", <span key="id" className={s.mono}>{b.id}</span>],
        ["Owner", b.owner_email ? <Link key="o" href={`/platform-admin/users/${b.owner_id}`}>{b.owner_email}</Link> : "—"],
        ["Billing contact", d.profile?.billing_contact], ["Billing email", d.profile?.billing_email ?? b.owner_email], ["Phone", d.profile?.phone],
        ["Country", d.profile?.country], ["Address", d.profile?.address], ["Currency", b.currency], ["Timezone", d.profile?.timezone ?? "Asia/Karachi"],
        ["Tax ID", d.profile?.tax_id], ["Registered", date(b.created_at, true)], ["Account status", <Badge key="st" status={d.status.status}/>],
      ]}/></Card>
      <div className={s.stack}>
        <Card title="Branches" flush>{!d.branches.length ? <p className={s.muted} style={{ padding: 18, margin: 0 }}>No branches.</p>
          : <ul className={s.list}>{d.branches.map(br => <li key={br.id} className={s.listItem}><span>{br.name}</span><Badge status={br.active ? "ACTIVE" : "ARCHIVED"} label={br.active ? "Active" : "Inactive"}/></li>)}</ul>}</Card>
        <Card title="Outstanding balance">{outstanding.length ? outstanding.map(([c, v]) => <div key={c} className={s.kpiValue}>{money(v, c)}</div>) : <p className={s.muted} style={{ margin: 0 }}>No unpaid ZYRO invoices.</p>}</Card>
      </div>
    </div>}

    {tab === "subscription" && <SubscriptionTab org={org} d={d} plans={plans.data ?? []}/>}

    {tab === "usage" && <Card title="Usage against plan limits" description="Active records only. Limits are enforced by the database at write time.">
      <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Resource</th><th>Usage</th><th>Plan entitlement</th></tr></thead><tbody>
        {([["Branches", "branches", d.usage.branches], ["Staff accounts", "staff", d.usage.staff], ["Products", "products", d.usage.products], ["Sales invoices this month", "monthly_invoices", d.usage.monthly_invoices]] as const).map(([label, key, used]) => {
          const ent = d.usage.limits[key];
          return <tr key={key}><td>{label}</td><td><Meter used={Number(used)} limit={ent ? ent.limit : null}/></td><td>{!sub ? <span className={s.muted}>No subscription — unrestricted</span> : ent ? (ent.enabled || key === "monthly_invoices" ? <Badge tone="green" label="Included"/> : <Badge tone="red" label="Not included"/>) : <span className={s.muted}>Not limited</span>}</td></tr>;
        })}
        <tr><td>Storage</td><td className={s.muted}>Not measured</td><td className={s.muted}>ZYRO does not store tenant files yet</td></tr>
      </tbody></table></div></Card>}

    {tab === "users" && <Card title="Members" flush>{!d.members.length ? <EmptyState title="No members"/> : <div className={s.tableWrap}><table className={s.table}>
      <thead><tr><th>User</th><th>Role</th><th>Branches</th><th>Status</th><th>Joined</th><th>Last sign-in</th></tr></thead>
      <tbody>{d.members.map(m => <tr key={m.user_id}><td><Cell title={m.email} href={`/platform-admin/users/${m.user_id}`}/></td><td>{title(m.role)}</td>
        <td className={s.wrap}>{m.role === "OWNER" ? "All branches" : m.branches.join(", ") || <span className={s.muted}>None</span>}</td>
        <td><Badge status={m.active ? "ACTIVE" : "SUSPENDED"} label={m.active ? "Active" : "Inactive"}/></td><td>{date(m.joined_at)}</td><td>{date(m.last_sign_in_at, true)}</td></tr>)}</tbody></table></div>}</Card>}

    {tab === "payments" && <div className={s.stack}>
      <Card title="ZYRO invoices" flush actions={<Link className={cx(s.btn, s.secondary, s.sm)} href={`/platform-admin/invoices?organization=${b.id}&test=include`}>All invoices</Link>}>
        {!d.invoices.length ? <EmptyState title="No invoices" body="Invoices issued by ZYRO to this business appear here."/> : <div className={s.tableWrap}><table className={s.table}>
          <thead><tr><th>Invoice</th><th>Type</th><th>Issued</th><th>Due</th><th className={s.right}>Total</th><th className={s.right}>Balance</th><th>Status</th></tr></thead>
          <tbody>{d.invoices.map(i => <tr key={i.id}><td><span className={s.row}><Cell title={i.number ?? "Draft"} href={`/platform-admin/invoices/${i.id}`}/>{i.test_mode && <TestTag/>}</span></td><td>{title(i.kind)}</td>
            <td>{date(i.issue_date)}</td><td>{date(i.due_date)}</td><td className={cx(s.right, s.tabular)}>{money(i.total_minor, i.currency)}</td>
            <td className={cx(s.right, s.tabular)}>{money(Number(i.total_minor) - Number(i.amount_paid_minor) - Number(i.amount_credited_minor), i.currency)}</td><td><Badge status={i.status}/></td></tr>)}</tbody></table></div>}</Card>
      <Card title="Payments & refunds" flush>{!d.payments.length ? <EmptyState title="No payments recorded"/> : <div className={s.tableWrap}><table className={s.table}>
        <thead><tr><th>Payment</th><th>Gateway</th><th>Date</th><th className={s.right}>Amount</th><th className={s.right}>Refunded</th><th>Status</th></tr></thead>
        <tbody>{d.payments.map(p => <tr key={p.id}><td><span className={s.row}><Cell title={shortId(p.id)} href={`/platform-admin/payments/${p.id}`}/>{p.environment === "SANDBOX" && <TestTag/>}</span></td>
          <td>{title(p.gateway)} · {title(p.method)}</td><td>{date(p.created_at, true)}</td><td className={cx(s.right, s.tabular)}>{money(p.amount_minor, p.currency)}</td>
          <td className={cx(s.right, s.tabular)}>{Number(p.refunded_minor) ? money(p.refunded_minor, p.currency) : "—"}</td><td><Badge status={p.status}/></td></tr>)}</tbody></table></div>}</Card>
    </div>}

    {tab === "activity" && <Card title="Administrative timeline" flush actions={<Link className={cx(s.btn, s.secondary, s.sm)} href={`/platform-admin/audit-logs?organization=${b.id}`}>Open in audit logs</Link>}>
      {!d.activity.length ? <EmptyState title="No activity recorded"/> : <ul className={s.list}>{d.activity.map((a, i) => <li key={i} className={s.listItem}>
        <span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{eventLabel(a.event)}</strong><span>{a.source === "platform" ? "Platform action" : "Business operation"}{a.reason ? ` · ${a.reason}` : ""}</span></span>
        <span className={s.faint} style={{ fontSize: 12 }}>{date(a.created_at, true)}</span></li>)}</ul>}</Card>}

    {tab === "notes" && <Card title="Internal notes" description="Visible only to platform administrators." actions={<ActionDialog {...noteDialog(org)} trigger={{ label: "Add note", variant: "primary", size: "sm", icon: <NotebookPen size={14}/> }}/>} flush>
      {!d.notes.length ? <EmptyState icon={<NotebookPen size={18}/>} title="No notes yet" body="Record context such as support conversations or payment arrangements."/>
        : <ul className={s.list}>{d.notes.map(n => <li key={n.id} className={s.listItem} style={{ alignItems: "flex-start" }}>
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{n.body}</p><span className={s.faint} style={{ fontSize: 12, whiteSpace: "nowrap" }}>{n.author_email} · {date(n.created_at, true)}</span></li>)}</ul>}</Card>}
  </>;
}

function SubscriptionTab({ org, d, plans }: { org: { id: string; name: string }; d: Detail; plans: PlanOption[] }) {
  const sub = d.subscription;
  if (!sub) return <Card><EmptyState title="No subscription" body="This business predates subscriptions or has not been enrolled. It keeps unrestricted access until a plan is assigned."
    action={<RowMenu label="Subscription actions" items={subscriptionMenu(org, null, plans)}/>}/></Card>;
  const str = (k: string) => (sub[k] ?? null) as string | null;
  return <div className={s.split}>
    <div className={s.stack}>
      <Card title="Current subscription" actions={<RowMenu label="Subscription actions" items={subscriptionMenu(org, { status: sub.status, billing_interval: sub.billing_interval, cancel_at_period_end: Boolean(sub.cancel_at_period_end),
        pending_plan_id: str("pending_plan_id"), pending_plan_name: sub.pending_plan_name, period_end: str("period_end"), trial_end: str("trial_end"), period_start: str("period_start") }, plans)}/>}>
        {sub.cancel_at_period_end && sub.status === "ACTIVE" && <div style={{ marginBottom: 14 }}><Callout tone="warn">Cancels at the end of the current period{str("cancellation_reason") ? ` — ${str("cancellation_reason")}` : ""}.</Callout></div>}
        {sub.pending_plan_name && <div style={{ marginBottom: 14 }}><Callout>Pending change to <strong>{sub.pending_plan_name}</strong> ({title(str("pending_interval"))}). It applies when the related invoice is paid or at period end.</Callout></div>}
        <DL items={[
          ["Plan", sub.plan?.name], ["Status", <Badge key="s" status={sub.status}/>], ["Billing interval", title(sub.billing_interval)],
          ["Amount", sub.billing_interval === "FREE" ? "Free" : money(sub.price_minor as number | null, (sub.price_currency as string) ?? "PKR")],
          ["Subscription ID", <span key="i" className={s.mono}>{shortId(org.id)}</span>], ["Started", date(str("created_at"))],
          ["Trial", str("trial_start") ? `${date(str("trial_start"))} – ${date(str("trial_end"))}` : "—"],
          ["Current period", str("period_start") ? `${date(str("period_start"))} – ${date(str("period_end"))}` : "—"],
          ["Next renewal", sub.billing_interval === "FREE" ? "Not required" : date(str("renewal_at"))],
          ["Grace until", date(str("grace_until"))], ["Discount", sub.coupon ? `${sub.coupon.code}${sub.coupon.remaining_cycles !== null ? ` · ${sub.coupon.remaining_cycles} cycle(s) left` : ""}` : "None"],
        ]}/>
        <div className={s.row} style={{ marginTop: 16 }}>
          <ActionDialog {...(sub.coupon ? { intent: "subscription.coupon", title: "Remove discount", description: "Future invoices are billed at full price.", submitLabel: "Remove", hidden: { id: org.id, remove: "1" } }
            : { intent: "subscription.coupon", title: "Apply discount", description: "Applies an active coupon to future invoices.", submitLabel: "Apply coupon", hidden: { id: org.id } })}
            trigger={{ label: sub.coupon ? "Remove discount" : "Apply discount", size: "sm" }}>
            {!sub.coupon && <label className={s.field}><span className={s.label}>Coupon code</span><input className={s.input} name="code" required maxLength={40}/></label>}
            <label className={s.field}><span className={s.label}>Reason<span className={s.req}>*</span></span><textarea className={s.textarea} name="reason" required minLength={3} maxLength={500}/></label>
          </ActionDialog>
          <Link className={cx(s.btn, s.secondary, s.sm)} href={`/platform-admin/invoices/new?organization=${org.id}`}>Create invoice</Link>
        </div>
      </Card>
      {sub.trial_extensions.length > 0 && <Card title="Trial extensions" flush><div className={s.tableWrap}><table className={s.table}>
        <thead><tr><th>Date</th><th>Previous end</th><th>New end</th><th className={s.right}>Days</th><th>Reason</th></tr></thead>
        <tbody>{sub.trial_extensions.map((t, i) => <tr key={i}><td>{date(t.created_at)}</td><td>{date(t.previous_end)}</td><td>{date(t.new_end)}</td><td className={cx(s.right, s.tabular)}>{t.days}</td><td className={s.wrap}>{t.reason}</td></tr>)}</tbody></table></div></Card>}
    </div>
    <Card title="Subscription timeline" flush>{!d.subscription_history.length ? <EmptyState title="No events"/> : <ul className={s.list}>{d.subscription_history.map((e, i) => <li key={i} className={s.listItem}>
      <span className={s.cellMain}><strong style={{ fontWeight: 500 }}>{title(e.event)}</strong><span>{e.previous_status ? `${labelFor(e.previous_status)} → ` : ""}{labelFor(e.status)}</span></span>
      <span className={s.faint} style={{ fontSize: 12 }}>{date(e.created_at, true)}</span></li>)}</ul>}</Card>
  </div>;
}
