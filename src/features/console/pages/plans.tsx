import Link from "next/link";
import { Archive, Check, Copy, Eye, History, Minus, Pencil, Plus, RotateCcw, Tags, TicketPercent } from "lucide-react";
import { param, read, type Params } from "../data";
import { count, date, minorToMajorInput, money, percent, title } from "../format";
import { ActionDialog, RowMenu, type DialogProps } from "../client";
import { Badge, Callout, Card, cx, EmptyState, ErrorState, Kpi, PageHeader, Segmented, styles as s } from "../ui";
import { Field } from "./dialogs";

type Plan = { id: string; name: string; code: string | null; description: string; plan_type: "FREE" | "PAID"; monthly_price_minor: number | null; yearly_price_minor: number | null; currency: string;
  active: boolean; visibility: "PUBLIC" | "HIDDEN"; recommended?: boolean; custom_pricing: boolean; archived_at: string | null; display_order: number; created_at: string; updated_at: string;
  features: Record<string, { enabled: boolean; limit: number | null }>; subscribers: number; mrr_minor: number; price_history: { monthly: number | null; yearly: number | null; currency: string; at: string }[] };
type Coupon = { id: string; code: string; description: string; kind: "PERCENT" | "FIXED"; percent_bps: number | null; amount_minor: number | null; currency: string | null; duration: string; duration_cycles: number | null;
  applies_to_interval: string; eligible_plan_ids: string[]; max_redemptions: number | null; redemptions: number; expires_at: string | null; active: boolean; created_at: string; active_redemptions: number };

export const FEATURES: { key: string; label: string; limit?: string; enforced: boolean }[] = [
  { key: "pos", label: "POS terminal", enforced: true }, { key: "catalog", label: "Product catalog", enforced: true }, { key: "inventory", label: "Inventory management", enforced: true },
  { key: "purchasing", label: "Purchasing", enforced: true }, { key: "branches", label: "Branches", limit: "Maximum branches", enforced: true },
  { key: "staff", label: "Staff accounts", limit: "Maximum staff", enforced: true }, { key: "products", label: "Products", limit: "Maximum products", enforced: true },
  { key: "monthly_invoices", label: "Sales invoices per month", limit: "Monthly invoice limit", enforced: true },
  { key: "multi_branch", label: "Multi-branch operations", enforced: false }, { key: "reports_standard", label: "Standard reporting", enforced: false },
  { key: "reports_advanced", label: "Advanced reporting", enforced: false }, { key: "analytics", label: "Analytics", enforced: false },
  { key: "priority_support", label: "Priority support", enforced: false }, { key: "storage_mb", label: "Storage", limit: "Storage limit (MB)", enforced: false },
];

function planDialog(plan?: Plan): Omit<DialogProps, "trigger"> {
  const f = (k: string) => plan?.features[k];
  return { intent: "plan.save", wide: true, title: plan ? `Edit ${plan.name}` : "Create plan", submitLabel: plan ? "Save plan" : "Create plan", hidden: plan ? { id: plan.id } : undefined, icon: <Tags size={16}/>,
    description: plan ? "Price changes apply to new subscriptions and renewals of businesses on list price. Existing subscriptions keep their recorded price; history is preserved." : "Set the commercial details and entitlements. Leave unpublished until prices are approved.",
    children: <>
      <div className={s.formGrid}>
        <Field label="Plan name" required><input className={s.input} name="name" required maxLength={120} defaultValue={plan?.name} placeholder="e.g. Professional"/></Field>
        <Field label="Unique identifier" help="Lowercase, e.g. professional. Used in integrations."><input className={s.input} name="code" maxLength={40} pattern="[a-z0-9][a-z0-9_\-]{1,39}" defaultValue={plan?.code ?? ""}/></Field>
        <Field label="Description" full><textarea className={s.textarea} name="description" maxLength={2000} defaultValue={plan?.description} placeholder="Who this plan is for."/></Field>
        <Field label="Plan type" help="All newly published ZYRO packages are paid."><input className={s.input} value="Paid subscription" readOnly/></Field>
        <Field label="Currency"><input className={s.input} name="currency" maxLength={3} defaultValue={plan?.currency ?? "PKR"} style={{ textTransform: "uppercase" }}/></Field>
        <Field label="Monthly price" help="Major units, e.g. 2500.00. Blank = not offered monthly."><input className={s.input} name="monthly" inputMode="decimal" defaultValue={minorToMajorInput(plan?.monthly_price_minor)}/></Field>
        <Field label="Annual price" help="Major units. Blank = not offered yearly."><input className={s.input} name="yearly" inputMode="decimal" defaultValue={minorToMajorInput(plan?.yearly_price_minor)}/></Field>
        <Field label="Visibility"><select className={s.select} name="visibility" defaultValue={plan?.visibility ?? "PUBLIC"}><option value="PUBLIC">Public — shown to business owners</option><option value="HIDDEN">Hidden — assigned by administrators only</option></select></Field>
        <Field label="Display order"><input className={s.input} type="number" name="display_order" min={-1000} max={1000} defaultValue={plan?.display_order ?? 0}/></Field>
        <label className={s.check}><input type="checkbox" name="recommended" defaultChecked={plan?.recommended ?? false}/><span>Recommend this plan on the homepage</span></label>
      </div>
      <fieldset className={s.fieldset}><legend>Feature entitlements</legend>
        <p className={s.help} style={{ margin: 0 }}>Limits are enforced by the database on every write. A blank limit means unlimited; 0 blocks new usage. Items marked “recorded” are shown to customers but not yet enforced by the POS.</p>
        <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Feature</th><th>Included</th><th>Limit</th><th>Enforcement</th></tr></thead><tbody>
          {FEATURES.map(x => <tr key={x.key}><td>{x.label}<input type="hidden" name={`f_${x.key}_present`} value="1"/></td>
            <td><input type="checkbox" name={`f_${x.key}`} defaultChecked={plan ? f(x.key)?.enabled ?? false : ["pos", "catalog"].includes(x.key)} aria-label={`Include ${x.label}`}/></td>
            <td>{x.limit ? <input className={s.input} style={{ width: 120 }} type="number" min={0} name={`l_${x.key}`} defaultValue={f(x.key)?.limit ?? ""} placeholder="Unlimited" aria-label={x.limit}/> : <span className={s.faint}>—</span>}</td>
            <td>{x.enforced ? <Badge tone="green" label="Server-enforced" plain/> : <Badge tone="gray" label="Recorded" plain/>}</td></tr>)}
        </tbody></table></div>
      </fieldset>
      <label className={s.check}><input type="checkbox" name="active" defaultChecked={plan?.active ?? false}/><span><span style={{ fontWeight: 500 }}>Published</span> — available for new assignments and trials</span></label>
    </> };
}

function couponDialog(plans: Plan[]): Omit<DialogProps, "trigger"> {
  return { intent: "coupon.save", wide: true, title: "Create coupon", submitLabel: "Create coupon", icon: <TicketPercent size={16}/>,
    description: "Discount terms are fixed after creation; availability (active, expiry, redemption limit) can be changed later.",
    children: <div className={s.formGrid}>
      <Field label="Promotion code" required help="Uppercase letters, digits, - and _."><input className={s.input} name="code" required maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9_\-]{2,39}" style={{ textTransform: "uppercase" }}/></Field>
      <Field label="Description"><input className={s.input} name="description" maxLength={300}/></Field>
      <Field label="Discount type"><select className={s.select} name="kind" defaultValue="PERCENT"><option value="PERCENT">Percentage</option><option value="FIXED">Fixed amount</option></select></Field>
      <Field label="Percentage" help="For percentage coupons, e.g. 20."><input className={s.input} name="percent" inputMode="decimal" placeholder="20"/></Field>
      <Field label="Fixed amount" help="For fixed coupons, major units."><input className={s.input} name="amount" inputMode="decimal" placeholder="500.00"/></Field>
      <Field label="Currency (fixed)"><input className={s.input} name="currency" defaultValue="PKR" maxLength={3}/></Field>
      <Field label="Duration"><select className={s.select} name="duration" defaultValue="ONCE"><option value="ONCE">First billing period only</option><option value="REPEATING">Several billing periods</option><option value="FOREVER">Every billing period</option></select></Field>
      <Field label="Number of periods" help="Only for “several billing periods”."><input className={s.input} type="number" name="duration_cycles" min={1} max={120}/></Field>
      <Field label="Applies to"><select className={s.select} name="applies_to_interval" defaultValue="ANY"><option value="ANY">Monthly and annual</option><option value="MONTHLY">Monthly only</option><option value="YEARLY">Annual only (annual discount)</option></select></Field>
      <Field label="Redemption limit"><input className={s.input} type="number" name="max_redemptions" min={1} placeholder="Unlimited"/></Field>
      <Field label="Expires on"><input className={s.input} type="date" name="expires_at"/></Field>
      <fieldset className={cx(s.fieldset, s.full)}><legend>Eligible plans (none selected = all paid plans)</legend>
        <div className={s.row}>{plans.filter(p => p.plan_type === "PAID" && !p.archived_at).map(p => <label key={p.id} className={s.check}><input type="checkbox" name="eligible_plan_ids" value={p.id}/>{p.name}</label>)}</div></fieldset>
    </div> };
}

const price = (p: Plan) => p.plan_type === "FREE" ? <span className={s.kpiValue}>Free</span> : p.custom_pricing ? <span className={s.kpiValue}>Custom</span>
  : <><span className={s.kpiValue}>{money(p.monthly_price_minor, p.currency)}</span><span className={s.muted}> / month</span>{p.yearly_price_minor !== null && <div className={s.muted} style={{ fontSize: 12.5 }}>{money(p.yearly_price_minor, p.currency)} / year</div>}</>;

export async function PlansPage({ sp }: { sp: Params }) {
  const view = param(sp, "view", ["plans", "compare", "coupons"]) ?? "plans";
  type Metrics = { active_plans: number; subscribed: number; trials: number; expired: number; mrr_minor: number; yearly_collected_minor: number; most_popular: string | null };
  const [catalog, coupons, metrics] = await Promise.all([read<Plan[]>("platform_paid_plan_catalog"), read<Coupon[]>("platform_coupons"), read<Metrics>("platform_paid_plan_metrics")]);
  if (catalog.error) return <><PageHeader title="Plans & Pricing"/><Card><ErrorState message={catalog.error}/></Card></>;
  const plans = catalog.data ?? []; const live = plans.filter(p => !p.archived_at); const archived = plans.filter(p => p.archived_at);
  return <>
    <PageHeader title="Plans & Pricing" description="Manage your three paid packages, their published prices and server-enforced limits. Starter is the only trial-eligible plan."
      actions={<>{view === "coupons" ? <ActionDialog {...couponDialog(plans)} trigger={{ label: "Create coupon", variant: "primary", icon: <Plus size={15}/> }}/>
        : <ActionDialog {...planDialog()} defaultOpen={sp.new === "1"} trigger={{ label: "Create plan", variant: "primary", icon: <Plus size={15}/> }}/>}</>}>
      <div style={{ marginTop: 14 }}><Segmented items={[["plans", "Plans"], ["compare", "Compare plans"], ["coupons", "Coupons & discounts"]].map(([k, l]) => ({ href: `/platform-admin/plans-and-pricing?view=${k}`, label: l, active: view === k }))}/></div>
    </PageHeader>
    {metrics.data && <div className={s.kpis}>
      <Kpi label="Published plans" value={count(metrics.data.active_plans)} hint="Active paid packages"/>
      <Kpi label="Subscribed businesses" value={count(metrics.data.subscribed)} hint="Active or past-due paid subscriptions"/>
      <Kpi label="Monthly recurring" value={money(metrics.data.mrr_minor,"PKR")} hint="Recorded subscription prices"/>
      <Kpi label="Annual billing collected" value={money(metrics.data.yearly_collected_minor,"PKR")} hint="Net paid yearly invoices, calendar year"/>
      <Kpi label="Active trials" value={count(metrics.data.trials)} hint="Starter trials still running"/>
      <Kpi label="Expired" value={count(metrics.data.expired)} hint="Expired subscription records"/>
      <Kpi label="Most popular" value={metrics.data.most_popular ?? "No subscribers"} hint="By current paid organizations"/>
    </div>}
    {view === "plans" && <>
      {!live.length ? <Card><EmptyState icon={<Tags size={18}/>} title="No plans yet" body="Create Starter, Professional and Enterprise with approved paid prices and server-enforced limits."
        action={<ActionDialog {...planDialog()} trigger={{ label: "Create first plan", variant: "primary", icon: <Plus size={15}/> }}/>}/></Card>
        : <div className={s.grid3}>{live.map(p => <section key={p.id} className={s.card} style={{ display: "flex", flexDirection: "column" }}>
          <div className={s.cardHeader}><div><h2 className={s.cardTitle}>{p.name}</h2><p className={s.cardDesc}>{p.code ? <span className={s.mono}>{p.code}</span> : "No identifier"}</p></div>
            <RowMenu items={[
              { kind: "dialog", label: "Edit plan", icon: <Pencil size={15}/>, dialog: planDialog(p) },
              { kind: "dialog", label: "Duplicate", icon: <Copy size={15}/>, dialog: { intent: "plan.duplicate", title: `Duplicate ${p.name}?`, description: "Creates a hidden, unpublished copy with the same prices and entitlements.", submitLabel: "Duplicate", hidden: { id: p.id } } },
              { kind: "link", label: "View subscribers", href: `/platform-admin/subscriptions?plan=${p.id}`, icon: <Eye size={15}/> },
              { kind: "link", label: "View revenue", href: `/platform-admin/revenue-analytics`, icon: <History size={15}/> },
              { kind: "separator" },
              { kind: "dialog", label: "Archive plan", icon: <Archive size={15}/>, danger: true, dialog: { intent: "plan.archive", title: `Archive ${p.name}?`, danger: true, hidden: { id: p.id, archive: "true" }, submitLabel: "Archive plan",
                description: `The plan is unpublished and hidden from new assignments. ${p.subscribers} current subscriber(s) keep their plan and recorded price.` } },
            ]}/></div>
          <div className={s.cardBody} style={{ display: "grid", gap: 14, flex: 1, alignContent: "start" }}>
            <div className={s.row}>{p.active ? <Badge status="PUBLISHED" label="Published"/> : <Badge status="DRAFT" label="Unpublished"/>}{p.visibility === "HIDDEN" && <Badge tone="gray" label="Hidden"/>}<Badge tone={p.plan_type === "FREE" ? "indigo" : "blue"} label={p.plan_type === "FREE" ? "Free" : p.custom_pricing ? "Custom" : "Paid"} plain/></div>
            <div>{price(p)}</div>
            {p.description && <p className={s.muted} style={{ margin: 0 }}>{p.description}</p>}
            <ul style={{ margin: 0, padding: 0, listStyle: "none", display: "grid", gap: 6 }}>{FEATURES.filter(x => p.features[x.key]?.enabled).slice(0, 8).map(x =>
              <li key={x.key} className={s.row} style={{ gap: 8, flexWrap: "nowrap" }}><Check size={14} style={{ color: "var(--c-green)", flex: "none" }}/>{x.label}{p.features[x.key]?.limit !== null && p.features[x.key]?.limit !== undefined && <span className={s.muted}> · {count(p.features[x.key].limit)}</span>}</li>)}</ul>
          </div>
          <div className={s.between} style={{ padding: "12px 18px", borderTop: "1px solid var(--c-border)", fontSize: 12.5 }}>
            <Link href={`/platform-admin/subscriptions?plan=${p.id}`} className={s.muted}><strong className={s.tabular} style={{ color: "var(--c-text)" }}>{count(p.subscribers)}</strong> subscribers</Link>
            <span className={s.muted}>MRR <strong className={s.tabular} style={{ color: "var(--c-text)" }}>{money(p.mrr_minor, p.currency, { compact: true })}</strong></span>
            <ActionDialog {...planDialog(p)} trigger={{ label: "Edit", size: "sm", icon: <Pencil size={13}/> }}/>
          </div>
        </section>)}</div>}
      {live.some(p => p.price_history.length > 1) && <Card title="Price history" description="Each price change is recorded. Existing subscriptions keep the price captured when they were assigned or renewed." flush>
        <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Plan</th><th>Effective</th><th className={s.right}>Monthly</th><th className={s.right}>Annual</th></tr></thead>
          <tbody>{live.flatMap(p => p.price_history.map((h, i) => <tr key={p.id + i}><td>{p.name}{i === 0 && <span className={s.muted}> (current)</span>}</td><td>{date(h.at, true)}</td>
            <td className={cx(s.right, s.tabular)}>{money(h.monthly, h.currency)}</td><td className={cx(s.right, s.tabular)}>{money(h.yearly, h.currency)}</td></tr>))}</tbody></table></div></Card>}
      {archived.length > 0 && <Card title="Archived plans" flush><ul className={s.list}>{archived.map(p => <li key={p.id} className={s.listItem}>
        <span className={s.cellMain}><strong>{p.name}</strong><span>Archived {date(p.archived_at)} · {count(p.subscribers)} subscriber(s) retained</span></span>
        <ActionDialog intent="plan.archive" title={`Restore ${p.name}?`} description="Restores the plan as unpublished so you can review it before publishing." submitLabel="Restore" hidden={{ id: p.id, archive: "false" }} trigger={{ label: "Restore", size: "sm", icon: <RotateCcw size={13}/> }}/>
      </li>)}</ul></Card>}
    </>}
    {view === "compare" && <Card title="Plan comparison" flush>{!live.length ? <EmptyState title="No plans to compare"/> : <div className={s.tableWrap}><table className={s.table}>
      <thead><tr><th>Feature</th>{live.map(p => <th key={p.id}>{p.name}</th>)}</tr></thead>
      <tbody><tr><td>Monthly price</td>{live.map(p => <td key={p.id} className={s.tabular}>{p.plan_type === "FREE" ? "Free" : p.custom_pricing ? "Custom" : money(p.monthly_price_minor, p.currency)}</td>)}</tr>
        <tr><td>Annual price</td>{live.map(p => <td key={p.id} className={s.tabular}>{p.plan_type === "FREE" ? "Free" : p.custom_pricing ? "Custom" : money(p.yearly_price_minor, p.currency)}</td>)}</tr>
        {FEATURES.map(x => <tr key={x.key}><td>{x.label}</td>{live.map(p => { const v = p.features[x.key]; return <td key={p.id}>{!v?.enabled && x.key !== "monthly_invoices" ? <Minus size={14} className={s.faint}/>
          : v?.limit !== null && v?.limit !== undefined ? <span className={s.tabular}>{count(v.limit)}</span> : v ? <span className={s.row} style={{ gap: 4 }}><Check size={14} style={{ color: "var(--c-green)" }}/>{x.limit ? "Unlimited" : ""}</span> : <Minus size={14} className={s.faint}/>}</td>; })}</tr>)}
        <tr><td>Subscribers</td>{live.map(p => <td key={p.id} className={s.tabular}>{count(p.subscribers)}</td>)}</tr></tbody></table></div>}</Card>}
    {view === "coupons" && <Card title="Coupons & discounts" flush>{coupons.error ? <ErrorState message={coupons.error}/> : !coupons.data?.length
      ? <EmptyState icon={<TicketPercent size={18}/>} title="No coupons" body="Create percentage or fixed discounts for first periods, annual billing or promotions." action={<ActionDialog {...couponDialog(plans)} trigger={{ label: "Create coupon", variant: "primary", icon: <Plus size={15}/> }}/>}/>
      : <div className={s.tableWrap}><table className={s.table}><thead><tr><th>Code</th><th>Discount</th><th>Duration</th><th>Applies to</th><th>Plans</th><th className={s.right}>Redemptions</th><th>Expires</th><th>Status</th><th aria-label="Actions"/></tr></thead>
        <tbody>{coupons.data.map(c => <tr key={c.id}><td><span className={s.cellMain}><strong className={s.mono}>{c.code}</strong>{c.description && <span>{c.description}</span>}</span></td>
          <td className={s.tabular}>{c.kind === "PERCENT" ? percent((c.percent_bps ?? 0) / 100, 2) : money(c.amount_minor, c.currency ?? "PKR")}</td>
          <td>{c.duration === "REPEATING" ? `${c.duration_cycles} periods` : c.duration === "ONCE" ? "First period" : "Forever"}</td><td>{c.applies_to_interval === "ANY" ? "All intervals" : title(c.applies_to_interval)}</td>
          <td className={s.wrap}>{c.eligible_plan_ids.length ? c.eligible_plan_ids.map(id => plans.find(p => p.id === id)?.name ?? "Plan").join(", ") : "All paid plans"}</td>
          <td className={cx(s.right, s.tabular)}>{count(c.redemptions)}{c.max_redemptions ? ` / ${count(c.max_redemptions)}` : ""}</td><td>{date(c.expires_at)}</td>
          <td>{c.active ? <Badge tone="green" label="Active"/> : <Badge tone="gray" label="Inactive"/>}</td>
          <td className={s.right}><ActionDialog intent="coupon.save" title={`Edit ${c.code}`} submitLabel="Save" hidden={{ id: c.id }} description="Discount terms cannot change after creation." trigger={{ label: "Edit", size: "sm" }}>
            <Field label="Description"><input className={s.input} name="description" maxLength={300} defaultValue={c.description}/></Field>
            <Field label="Redemption limit"><input className={s.input} type="number" name="max_redemptions" min={1} defaultValue={c.max_redemptions ?? ""}/></Field>
            <Field label="Expires on"><input className={s.input} type="date" name="expires_at" defaultValue={c.expires_at?.slice(0, 10) ?? ""}/></Field>
            <label className={s.check}><input type="checkbox" name="active" defaultChecked={c.active}/>Active</label>
          </ActionDialog></td></tr>)}</tbody></table></div>}</Card>}
    {view === "plans" && <Callout>Initial published prices and limits can be edited here. Changes affect new signups; existing subscriptions retain their recorded price.</Callout>}
  </>;
}
