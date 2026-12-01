import Link from "next/link";
import { Download, Info } from "lucide-react";
import { param, read, type Params } from "../data";
import { count, date, money, percent, title } from "../format";
import { bucketLabel, resolveRange } from "../range";
import { AreaChart, AutoSubmitSelect, PrintButton, StackedBars } from "../client";
import { BarList, Callout, Card, cx, ErrorState, href, Kpi, PageHeader, Segmented, styles as s } from "../ui";

type Analytics = { currency: string; currencies: string[];
  kpis: { mrr: number; arr: number; paying_customers: number; collected: number; refunds: number; net_collected: number; gross_invoiced: number; outstanding: number; new_mrr: number; expansion_mrr: number;
    contraction_mrr: number; churned_mrr: number; arpu: number | null; customer_churn_monthly_pct: number | null; ltv: number | null; ltv_note: string | null; cac: null; cac_note: string; sandbox_collected: number };
  movement: { starting_mrr: number; new: number; reactivation: number; baseline: number; expansion: number; contraction: number; churn: number; ending_mrr: number; tracking_since: string | null };
  by_plan: { plan: string; mrr: number; customers: number }[]; by_interval: Record<string, number>;
  retention: { customers_at_start: number; churned_customers: number; revenue_churn_pct: number | null; renewals_issued: number; renewals_paid: number; trials_started: number; trials_converted: number; cancellation_reasons: { reason: string; count: number }[] } };
type Bucket = { bucket: string; collected: number; refunds: number; invoiced: number; sandbox: number; mrr: number; payments_succeeded: number; payments_failed: number; paying_customers: number; churned: number; new_businesses: number };

export async function RevenuePage({ sp }: { sp: Params }) {
  const range = resolveRange(sp, "12m");
  const currency = (param(sp, "currency")?.match(/^[A-Z]{3}$/) ? param(sp, "currency") : "PKR")!;
  const [a, series] = await Promise.all([
    read<Analytics>("platform_revenue_analytics", { p_from: range.from, p_to: range.to, p_currency: currency }),
    read<Bucket[]>("platform_revenue_series", { p_from: range.from, p_to: range.to, p_bucket: range.bucket, p_currency: currency }),
  ]);
  if (a.error || !a.data) return <><PageHeader title="Revenue Analytics"/><Card><ErrorState message={a.error ?? "Unavailable"}/></Card></>;
  const k = a.data.kpis; const m = a.data.movement; const r = a.data.retention; const cur = a.data.currency;
  const b = series.data ?? []; const labels = b.map(x => bucketLabel(x.bucket, range.bucket));
  const base = "/platform-admin/revenue-analytics";
  const steps: [string, number, string][] = [["Starting MRR", m.starting_mrr, "var(--c-chart-2)"], ["New subscriptions", Number(m.new) + Number(m.baseline), "var(--c-chart-3)"], ["Reactivations", m.reactivation, "var(--c-chart-3)"],
    ["Upgrades (expansion)", m.expansion, "var(--c-chart-3)"], ["Downgrades (contraction)", m.contraction, "var(--c-chart-4)"], ["Cancellations (churn)", m.churn, "var(--c-chart-4)"], ["Ending MRR", m.ending_mrr, "var(--c-chart-1)"]];
  const maxStep = Math.max(1, ...steps.map(([, v]) => Math.abs(Number(v))));
  return <>
    <PageHeader title="Revenue Analytics" description={`Financial intelligence from recorded subscriptions, invoices and verified payments · ${date(range.from)} – ${date(range.to)} · ${cur}`}
      actions={<><a className={cx(s.btn, s.secondary)} href={href("/platform-admin/export/revenue", sp, {})}><Download size={15}/>Export CSV</a><PrintButton label="Save as PDF"/></>}>
      <form className={s.row} style={{ marginTop: 14 }} action={base} method="get">
        <Segmented items={[["30d", "30 days"], ["90d", "90 days"], ["12m", "12 months"]].map(([key, label]) => ({ href: href(base, sp, { range: key, from: null, to: null }), label, active: range.key === key }))}/>
        <input type="hidden" name="range" value="custom"/>
        <input className={s.input} style={{ width: 150 }} type="date" name="from" defaultValue={range.from} aria-label="From"/>
        <input className={s.input} style={{ width: 150 }} type="date" name="to" defaultValue={range.to} aria-label="To"/>
        <AutoSubmitSelect name="currency" defaultValue={cur} aria-label="Currency" style={{ width: 110 }}>{(a.data.currencies.length ? a.data.currencies : ["PKR"]).map(c => <option key={c} value={c}>{c}</option>)}</AutoSubmitSelect>
        <button className={cx(s.btn, s.secondary)}>Apply</button>
      </form>
    </PageHeader>
    <div className={s.kpis}>
      <Kpi label="MRR" value={money(k.mrr, cur)} hint="Active and past-due paid subscriptions at recorded price; yearly ÷ 12. Excludes trials, Free and one-time charges."/>
      <Kpi label="ARR" value={money(k.arr, cur)} hint="MRR × 12."/>
      <Kpi label="Total collected" value={money(k.collected, cur)} hint="Verified payments settled in the range (sandbox excluded)."/>
      <Kpi label="Gross invoiced" value={money(k.gross_invoiced, cur)} hint="Total of issued, non-void, non-test invoices in the range. Invoiced ≠ collected."/>
      <Kpi label="Net collected" value={money(k.net_collected, cur)} hint="Collected minus refunds recorded in the range."/>
      <Kpi label="New MRR" value={money(k.new_mrr, cur)} hint="MRR from new and reactivated subscriptions in the range."/>
      <Kpi label="Expansion MRR" value={money(k.expansion_mrr, cur)} hint="Increase from upgrades in the range."/>
      <Kpi label="Contraction MRR" value={money(k.contraction_mrr, cur)} hint="Decrease from downgrades in the range."/>
      <Kpi label="Churned MRR" value={money(k.churned_mrr, cur)} hint="MRR lost to cancellations, expiries, pauses and suspensions."/>
      <Kpi label="ARPU" value={k.arpu === null ? "—" : money(k.arpu, cur)} hint="MRR ÷ paying customers."/>
      <Kpi label="LTV" value={k.ltv === null ? "—" : money(k.ltv, cur)} hint={k.ltv_note ?? "ARPU ÷ monthly customer churn rate."} delta={k.ltv === null ? <span className={cx(s.delta, s.deltaFlat)}>{k.ltv_note}</span> : undefined}/>
      <Kpi label="CAC" value="—" hint={k.cac_note} delta={<span className={cx(s.delta, s.deltaFlat)}>No acquisition cost data</span>}/>
    </div>
    {Number(k.sandbox_collected) > 0 && <Callout tone="warn">{money(k.sandbox_collected, cur)} of Safepay sandbox TEST payments in this range are excluded from every figure on this page.</Callout>}
    {series.error ? <Card><ErrorState message={series.error}/></Card> : <>
      <div className={s.grid2}>
        <Card title="MRR trend" description={`End-of-period MRR · current ARR ${money(k.arr, cur, { compact: true })} (MRR × 12)`}><AreaChart labels={labels} currency={cur} series={[
          { name: "MRR", color: "var(--c-chart-1)", values: b.map(x => Number(x.mrr)) }]}/></Card>
        <Card title="Revenue" description={`Collected, refunds and invoiced per ${range.bucket}`}><AreaChart labels={labels} currency={cur} series={[
          { name: "Collected", color: "var(--c-chart-1)", values: b.map(x => Number(x.collected)) }, { name: "Invoiced", color: "var(--c-chart-2)", values: b.map(x => Number(x.invoiced)), dashed: true },
          { name: "Refunds", color: "var(--c-chart-4)", values: b.map(x => Number(x.refunds)) }]}/></Card>
        <Card title="Customers" description="Paying customers and churned customers"><StackedBars labels={labels} series={[
          { name: "Paying customers", color: "var(--c-chart-1)", values: b.map(x => Number(x.paying_customers)) }, { name: "Churned", color: "var(--c-chart-4)", values: b.map(x => Number(x.churned)) }]}/></Card>
        <Card title="Payment outcomes" description="Includes sandbox attempts (gateway health)"><StackedBars labels={labels} series={[
          { name: "Succeeded", color: "var(--c-chart-3)", values: b.map(x => Number(x.payments_succeeded)) }, { name: "Failed", color: "var(--c-chart-4)", values: b.map(x => Number(x.payments_failed)) }]}/>
          <p className={s.muted} style={{ margin: "8px 0 0", fontSize: 12.5 }}>Success rate in range: <strong>{(() => { const ok = b.reduce((n, x) => n + Number(x.payments_succeeded), 0), bad = b.reduce((n, x) => n + Number(x.payments_failed), 0); return ok + bad ? percent((ok / (ok + bad)) * 100) : "—"; })()}</strong></p></Card>
      </div>
    </>}
    <div className={s.split}>
      <Card title="MRR movement" description={m.tracking_since ? `Tracked since ${date(m.tracking_since)} (the MRR ledger starts when the Control Center migration is deployed)` : "No MRR movements recorded yet"}>
        <div className={s.waterfall}>{steps.map(([label, v, color]) => <div key={label} className={s.barRow} style={{ gridTemplateColumns: "minmax(140px, 200px) 1fr minmax(110px, auto)" }}>
          <span style={{ fontWeight: label.includes("MRR") ? 600 : 400 }}>{label}</span>
          <span className={s.barTrack}><span style={{ width: `${(Math.abs(Number(v)) / maxStep) * 100}%`, background: color }}/></span>
          <span className={s.tabular} style={{ textAlign: "right" }}>{!label.includes("MRR") && Number(v) > 0 ? "+" : ""}{money(v, cur)}</span></div>)}</div>
        {Number(m.baseline) > 0 && <p className={s.help} style={{ marginBottom: 0 }}>“New subscriptions” includes {money(m.baseline, cur)} of pre-existing MRR recorded as the ledger baseline.</p>}
      </Card>
      <div className={s.stack}>
        <Card title="Revenue by plan"><BarList items={a.data.by_plan.map(p => ({ label: `${p.plan} (${p.customers})`, value: Number(p.mrr), display: money(p.mrr, cur, { compact: true }) }))} empty="No paid MRR yet."/></Card>
        <Card title="Revenue by billing interval"><BarList items={Object.entries(a.data.by_interval).map(([i, v]) => ({ label: title(i), value: Number(v), display: money(v, cur, { compact: true }) }))} empty="No paid MRR yet."/></Card>
      </div>
    </div>
    <div className={s.grid2}>
      <Card title="Retention"><div className={s.kpis} style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
        <div><div className={s.kpiLabel}>Customer churn</div><div className={s.kpiValue} style={{ fontSize: 19 }}>{percent(k.customer_churn_monthly_pct, 2)}</div><span className={s.help}>per month · {count(r.churned_customers)} of {count(r.customers_at_start)}</span></div>
        <div><div className={s.kpiLabel}>Revenue churn</div><div className={s.kpiValue} style={{ fontSize: 19 }}>{percent(r.revenue_churn_pct, 2)}</div><span className={s.help}>contraction + churn ÷ starting MRR</span></div>
        <div><div className={s.kpiLabel}>Renewal success</div><div className={s.kpiValue} style={{ fontSize: 19 }}>{r.renewals_issued ? percent((r.renewals_paid / r.renewals_issued) * 100) : "—"}</div><span className={s.help}>{count(r.renewals_paid)} of {count(r.renewals_issued)} renewal invoices paid</span></div>
        <div><div className={s.kpiLabel}>Retention</div><div className={s.kpiValue} style={{ fontSize: 19 }}>{r.customers_at_start ? percent(((r.customers_at_start - r.churned_customers) / r.customers_at_start) * 100) : "—"}</div><span className={s.help}>customers kept in range</span></div>
        <div><div className={s.kpiLabel}>Trial conversion</div><div className={s.kpiValue} style={{ fontSize: 19 }}>{r.trials_started ? percent((r.trials_converted / r.trials_started) * 100) : "—"}</div><span className={s.help}>{count(r.trials_converted)} converted · {count(r.trials_started)} started</span></div>
      </div></Card>
      <Card title="Cancellation reasons"><BarList items={r.cancellation_reasons.map(x => ({ label: x.reason, value: x.count, display: count(x.count) }))} empty="No cancellations recorded."/></Card>
    </div>
    <Callout icon={<Info size={15}/>}><strong>Definitions.</strong> MRR/ARR are recurring run-rates, not cash. <em>Invoiced</em> is what ZYRO billed; <em>collected</em> is verified money received; <em>outstanding receivables</em> ({money(k.outstanding, cur)}) is issued but unpaid. Recognized revenue is not computed. Currencies are never added together — switch currency above. Sandbox payments are excluded. <Link href="/platform-admin/invoices?status=OVERDUE" style={{ textDecoration: "underline" }}>Review overdue invoices</Link>.</Callout>
  </>;
}
