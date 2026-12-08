import Image from "next/image";
import Link from "next/link";
import { CalendarPlus, Mail, Timer } from "lucide-react";
import { read, type Params } from "../data";
import { count, date, daysUntil, percent } from "../format";
import { sectionById } from "../settings-schema";
import { ActionDialog, InlineForm } from "../client";
import { Badge, Callout, Card, Cell, cx, EmptyState, ErrorState, Kpi, PageHeader, styles as s } from "../ui";
import { extendTrialDialog, type PlanOption } from "./dialogs";
import { SettingFields } from "./setting-fields";
import { requireOwner } from "@/features/platform/access";

type TrialOverview = { started_total: number; started_30d: number; active: number; expired: number; converted: number; avg_conversion_days: number | null; extensions: number;
  active_trials: { organization_id: string; business_name: string; plan_name: string; trial_start: string; trial_end: string; extended_days: number }[];
  recent_extensions: { business_name: string; organization_id: string; previous_end: string; new_end: string; days: number; reason: string; by: string | null; at: string }[] };
type Settings = Record<string, { value: Record<string, unknown> }>;

function render(template: string, values: Record<string, string>) { return template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? `{${k}}`); }

export async function TrialsPage({ now }: { sp: Params; now: number }) {
  const { client, user } = await requireOwner();
  const [overview, plans, settings, config] = await Promise.all([
    read<TrialOverview>("platform_trial_overview"), read<PlanOption[]>("platform_plan_catalog"), read<Settings>("platform_settings_read"),
    client.from("trial_configuration").select("enabled,duration_days,plan_id,updated_at").maybeSingle(),
  ]);
  if (overview.error || !overview.data || plans.error || settings.error || !settings.data || config.error || !config.data) {
    return <><PageHeader title="Trial Configuration"/><Card><ErrorState
      message={overview.error ?? plans.error ?? settings.error ?? "Trial configuration could not be loaded."}
      retryHref="/platform-admin/trial-configuration"
    /></Card></>;
  }
  const o = overview.data!; const cfg = config.data; const policy = settings.data?.trials?.value ?? {};
  const paidPlans = (plans.data ?? []).filter(p => p.plan_type === "PAID" && p.code === "starter" && p.active && !p.archived_at);
  const trialPlan = (plans.data ?? []).find(p => p.id === cfg.plan_id);
  const section = sectionById("trials")!;
  const subject = render(String(policy.email_subject_7_days || "Your ZYRO trial ends in {days} days"), { days: "7", business: "Alpha Traders", plan: trialPlan?.name ?? "your plan", date: date(new Date(now + 7 * 864e5).toISOString()) });
  const body = render(String(policy.email_body_7_days || "Hi {business}, your trial of {plan} ends on {date}. Choose a plan to keep selling without interruption."),
    { days: "7", business: "Alpha Traders", plan: trialPlan?.name ?? "your plan", date: date(new Date(now + 7 * 864e5).toISOString()) });
  return <>
    <PageHeader title="Trial Configuration" description="Global free-trial rules for new businesses. Changes apply to future trials; existing trial dates are never rewritten."/>
    <div className={s.kpis}>
      <Kpi label="Trials started (30d)" value={count(o.started_30d)} hint={`All time: ${count(o.started_total)}`}/>
      <Kpi label="Active trials" value={count(o.active)} hint="Trials that have not ended." href="/platform-admin/subscriptions?status=TRIALING"/>
      <Kpi label="Expired trials" value={count(o.expired)} hint="Trials that ended without converting to a paid period."/>
      <Kpi label="Converted" value={count(o.converted)} hint="Businesses that moved from Trial to Active (paid)."/>
      <Kpi label="Conversion rate" value={o.started_total ? percent((o.converted / o.started_total) * 100) : "—"} hint="Converted ÷ trials started (all time)."/>
      <Kpi label="Avg. time to convert" value={o.avg_conversion_days === null ? "—" : `${o.avg_conversion_days} days`} hint="From trial start to first paid activation."/>
      <Kpi label="Extensions granted" value={count(o.extensions)} hint="Individual trial extensions recorded with reasons."/>
    </div>
    <div className={s.split}>
      <Card title="Global trial settings" description={`Last changed ${date(cfg.updated_at, true)}`}>
        <InlineForm intent="trial.configure">
          <label className={s.check}><input type="checkbox" name="enabled" defaultChecked={cfg.enabled}/><span><span style={{ fontWeight: 500 }}>Enable free trials for new businesses</span><br/>
            <span className={s.help}>Each business can receive at most one trial (one subscription record per organization).</span></span></label>
          <div className={s.formGrid}>
            <label className={s.field}><span className={s.label}>Default duration<span className={s.req}>*</span></span>
              <span className={s.row} style={{ flexWrap: "nowrap" }}><input className={s.input} type="number" name="days" min={1} max={365} required defaultValue={cfg.duration_days}/><span className={s.muted}>days</span></span></label>
            <label className={s.field}><span className={s.label}>Default trial plan</span>
              <select className={s.select} name="plan" defaultValue={cfg.plan_id ?? ""}><option value="">No plan selected</option>{paidPlans.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
              <span className={s.help}>Only the published Starter plan is eligible for a trial.</span></label>
          </div>
          {!paidPlans.length && <Callout tone="warn">Publish a paid plan in <Link href="/platform-admin/plans-and-pricing" style={{ textDecoration: "underline" }}>Plans & Pricing</Link> before enabling trials.</Callout>}
          <fieldset className={s.fieldset}><legend>Conversion & expiry</legend>
            <SettingFields fields={section.fields} values={policy} only={["require_payment_method", "auto_convert", "grace_days", "expiration_behavior", "max_extension_days"]}/></fieldset>
          <fieldset className={s.fieldset}><legend>Notification schedule</legend>
            <SettingFields fields={section.fields} values={policy} only={["notify_started", "notify_7_days", "notify_3_days", "notify_1_day", "notify_expired", "notify_converted", "email_subject_7_days", "email_body_7_days"]}/>
            <p className={s.help} style={{ margin: 0 }}>Placeholders: {"{business}"}, {"{plan}"}, {"{days}"}, {"{date}"}. Emails use ZYRO branding.</p></fieldset>
        </InlineForm>
      </Card>
      <div className={s.stack}>
        <Card title="Reminder preview" description="Rendered with sample values">
          <div style={{ border: "1px solid var(--c-border)", borderRadius: 8, overflow: "hidden" }}>
            <div style={{ padding: "10px 14px", background: "var(--c-subtle)", fontSize: 12 }}><span className={s.muted}>From:</span> ZYRO &nbsp;·&nbsp; <span className={s.muted}>Subject:</span> <strong>{subject}</strong></div>
            <div style={{ padding: 16 }}><Image src="/brand/zyro-light.svg" alt="ZYRO" width={94} height={28} style={{ marginBottom: 12 }}/><p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{body}</p></div>
          </div>
          <div className={s.row} style={{ marginTop: 12 }}>
            <a className={cx(s.btn, s.secondary, s.sm)} href={`mailto:${user.email ?? ""}?subject=${encodeURIComponent("[Test] " + subject)}&body=${encodeURIComponent(body)}`}><Mail size={14}/>Send test to myself</a>
          </div>
          <p className={s.help} style={{ marginBottom: 0 }}>Automatic delivery needs a transactional email provider and a scheduled job; neither is connected yet. The test opens your mail app with the rendered message.</p>
        </Card>
        <Card title="Trial plan"><p style={{ margin: 0 }}>{trialPlan ? <><strong>{trialPlan.name}</strong> · {cfg.duration_days} days · {cfg.enabled ? <Badge tone="green" label="Enrollment on"/> : <Badge tone="gray" label="Enrollment paused"/>}</> : <span className={s.muted}>No trial plan selected.</span>}</p></Card>
      </div>
    </div>
    <Card title="Trials" description="Current trials and those that ended in the last 30 days" flush>
      {!o.active_trials.length ? <EmptyState icon={<Timer size={18}/>} title="No active trials"/> : <div className={s.tableWrap}><table className={s.table}>
        <thead><tr><th>Business</th><th>Plan</th><th>Started</th><th>Ends</th><th className={s.right}>Days left</th><th className={s.right}>Extended</th><th aria-label="Actions"/></tr></thead>
        <tbody>{o.active_trials.map(t => { const left = daysUntil(t.trial_end, now) ?? 0; return <tr key={t.organization_id}>
          <td><Cell title={t.business_name} href={`/platform-admin/businesses/${t.organization_id}?tab=subscription`}/></td><td>{t.plan_name}</td><td>{date(t.trial_start)}</td><td>{date(t.trial_end)}</td>
          <td className={cx(s.right, s.tabular)}>{left > 0 ? <Badge tone={left <= 3 ? "orange" : "blue"} label={`${left} days`} plain/> : <Badge tone="gray" label="Ended" plain/>}</td>
          <td className={cx(s.right, s.tabular)}>{t.extended_days ? `${t.extended_days} days` : "—"}</td>
          <td className={s.right}><ActionDialog {...extendTrialDialog({ id: t.organization_id, name: t.business_name }, `Maximum total extension: ${String(policy.max_extension_days ?? 30)} days.`)} trigger={{ label: "Extend", size: "sm", icon: <CalendarPlus size={13}/> }}/></td>
        </tr>; })}</tbody></table></div>}
    </Card>
    {o.recent_extensions.length > 0 && <Card title="Extension history" flush><div className={s.tableWrap}><table className={s.table}>
      <thead><tr><th>Business</th><th>Previous end</th><th>New end</th><th className={s.right}>Days</th><th>Reason</th><th>Administrator</th><th>When</th></tr></thead>
      <tbody>{o.recent_extensions.map((e, i) => <tr key={i}><td><Cell title={e.business_name} href={`/platform-admin/businesses/${e.organization_id}`}/></td><td>{date(e.previous_end)}</td><td>{date(e.new_end)}</td>
        <td className={cx(s.right, s.tabular)}>{e.days}</td><td className={s.wrap}>{e.reason}</td><td>{e.by ?? "—"}</td><td>{date(e.at, true)}</td></tr>)}</tbody></table></div></Card>}
  </>;
}
