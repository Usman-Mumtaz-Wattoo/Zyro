import { singleValueParams } from "@/lib/query-params";
import { cookies } from "next/headers";
import { readBilling } from "@/features/subscriptions/billing-read";
import { billingPrice, capacity, deadlinePassed, displayLabel, paymentNeedsConfirmation, subscriptionGuidance, type BillingSubscription } from "@/features/subscriptions/billing-model";
import { safepayStatus } from "@/features/console/safepay";
import { remainingTrialDays } from "@/features/subscriptions/model";
import { cancelScheduledChange, cancelSubscription, refreshPayments } from "@/features/subscriptions/checkout-actions";
import { pricingIntent } from "@/features/subscriptions/pricing-intent";
import { PlanGrid } from "@/features/subscriptions/plan-grid";
import styles from "@/features/subscriptions/billing-ui.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing" };
const date = (value: string | null | undefined) => value ? new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(value)) : "Not scheduled";
const tone = (status: string) => ["ACTIVE", "SUCCEEDED", "PAID"].includes(status) ? styles.ok : ["TRIALING", "PENDING", "PROCESSING", "ISSUED", "PARTIALLY_PAID"].includes(status) ? styles.warn : styles.bad;
const intervalName = (i: string) => i === "YEARLY" ? "Yearly" : i === "MONTHLY" ? "Monthly" : displayLabel(i);

export default async function BillingPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { notice } = singleValueParams(await searchParams);
  const billing = await readBilling();
  const stored = (await cookies()).get("zyro_pricing_intent")?.value?.split(":") ?? [];
  const intent = pricingIntent(stored[0], stored[1]);
  const current: BillingSubscription | null = billing.subscription;
  const plan = current?.subscription_plans ?? null;
  const expired = current ? deadlinePassed(current) : false;
  const open = billing.invoices.find(i => ["ISSUED", "PARTIALLY_PAID", "OVERDUE"].includes(i.status));
  const openPlan = open ? billing.plans.find(p => p.id === open.plan_id) : null;
  const lastPayment = billing.payments[0];
  const statusLabel = !current ? "No plan" : expired ? "Expired" : displayLabel(current.status);
  const feature = (key: string) => plan?.plan_features.find(f => f.feature === key) ?? (plan ? { feature: key, enabled: false, limit_value: null } : undefined);
  const nextBilling = current?.status === "ACTIVE" && !expired ? current.renewal_at ?? current.period_end : null;
  return <main className={`workspace workspace-panel ${styles.page}`}>
    <header className={styles.head}><span className="eyebrow">BILLING</span><h1>Billing &amp; subscription</h1><p>Your plan, payments and invoices for this business.</p></header>
    {notice === "refreshed" && <p role="status" className={styles.callout}>Payment status refreshed from Safepay.</p>}
    {notice === "refresh-failed" && <p role="alert" className={styles.callout}>Some payment statuses could not be checked with Safepay. Check again later before making another payment.</p>}
    {notice === "nothing-to-refresh" && <p role="status" className={styles.callout}>There are no pending payments with a Safepay reference to check.</p>}
    {notice === "cancel-change-failed" && <p role="alert" className={styles.callout}>The scheduled plan change could not be cancelled. Review your plan and try again.</p>}
    {notice === "change-cancelled" && <p role="status" className={styles.callout}>Your scheduled plan change was cancelled.</p>}
    {billing.payments.some(p => paymentNeedsConfirmation({ ...p, invoice_status: p.invoice_status ?? billing.invoices.find(i => i.number === p.invoice_number)?.status })) && <form action={refreshPayments} className={styles.callout}><p>A payment is waiting for confirmation from Safepay. If you already paid, check it now.</p><button className="button secondary" type="submit">Check payment status</button></form>}
    {notice === "scheduled" && <p role="status" className={styles.callout}>Your plan change is scheduled for your next renewal. Nothing is charged today.</p>}
    {notice === "trial-unavailable" && <p role="status" className={styles.callout}>A free trial is not available for this business. Choose a plan below to subscribe.</p>}

    <section className={styles.card} aria-labelledby="current">
      <div className={styles.cardHead}><h2 id="current">{plan?.name ?? "Current subscription"}</h2><span className={`${styles.badge} ${current ? tone(expired ? "EXPIRED" : current.status) : styles.warn}`}>{statusLabel}</span></div>
      {billing.subscriptionError ? <p role="status">{billing.subscriptionFailure}</p> : !current ? <p className={styles.muted}>This business has no plan yet. {billing.trial.eligible ? `You can start your ${billing.trial.days}-day free trial or subscribe below.` : "Choose a plan below to get started."}</p> : <>
        <p className={styles.muted}>{expired ? "Your recorded period has ended. Subscribe below to continue using restricted features." : subscriptionGuidance(current)}</p>
        <dl className={styles.facts}>
          <div><dt>Billing</dt><dd>{current.status === "TRIALING" ? "Free trial" : intervalName(current.billing_interval)}</dd></div>
          {current.trial_start && <div><dt>Trial started</dt><dd>{date(current.trial_start)}</dd></div>}
          {current.trial_end && <div><dt>Trial ends</dt><dd>{date(current.trial_end)}{current.status === "TRIALING" && !expired ? ` · ${remainingTrialDays(current.trial_end)} days left` : ""}</dd></div>}
          {current.status === "ACTIVE" && <div><dt>Current period</dt><dd>{date(current.period_start)} – {date(current.period_end)}</dd></div>}
          <div><dt>Next billing date</dt><dd>{nextBilling ? date(nextBilling) : current.status === "TRIALING" ? "None — no charge is scheduled" : "None scheduled"}</dd></div>
          <div><dt>Latest payment</dt><dd>{lastPayment ? <span className={`${styles.badge} ${tone(lastPayment.status)}`}>{displayLabel(lastPayment.status)}</span> : "No payments yet"}</dd></div>
        </dl>
        <div className={styles.limits}>{(["branches", "staff", "products"] as const).map(key => { const metric = capacity(billing.usage[key], feature(key)); return <div className={styles.limit} key={key}><small>{displayLabel(key)}</small><strong>{billing.usage[key] ?? "—"}</strong><small>{metric.label}</small>{metric.percent !== null && <progress max={100} value={metric.percent} aria-label={`${key} capacity used`} />}</div>; })}</div>
      </>}
      {current?.pending_plan_id && current.period_end && (() => { const next = billing.plans.find(p => p.id === current.pending_plan_id); return <form action={cancelScheduledChange} className={styles.callout}><p><strong>Scheduled change:</strong> {next?.name ?? "A new plan"} ({intervalName(current.pending_interval ?? current.billing_interval)}) starts on {date(current.period_end)}. Nothing is charged until then.</p><button className="button secondary" type="submit">Cancel scheduled change</button></form>; })()}
      {open && openPlan && <div className={styles.callout}><p><strong>Invoice {open.number}</strong> for {openPlan.name} ({intervalName(open.billing_interval)}) · {billingPrice(Number(open.total_minor) - Number(open.amount_paid_minor), open.currency)} is waiting for payment. Choose that plan below to pay with Safepay.</p></div>}
    </section>

    <section aria-labelledby="plans"><div className={styles.cardHead}><h2 id="plans">Plans</h2></div>
      {billing.plansError ? <p role="status">{billing.plansFailure}</p> : !billing.plans.length ? <p className={styles.muted}>No plans are published yet.</p> :
        <PlanGrid plans={billing.plans} subscription={current} trialEligible={billing.trial.eligible} trialDays={billing.trial.days} intent={intent} />}
      {!safepayStatus().liveRequested && <p className={styles.callout}><strong>Demo / Test Mode</strong> · Use a Safepay test card. No money is charged.</p>}
    </section>

    <section className={styles.card} aria-labelledby="payments"><div className={styles.cardHead}><h2 id="payments">Payment history</h2></div>
      {billing.paymentsFailure ? <p role="alert">{billing.paymentsFailure}</p> : billing.payments.length ? <div className={styles.tableWrap}><table><thead><tr><th>Date</th><th>Reference</th><th>Plan</th><th>Amount</th><th>Status</th><th>Provider</th></tr></thead><tbody>
        {billing.payments.map(p => <tr key={p.id}><td>{date(p.date)}</td><td>{p.reference ?? "—"}</td><td>{p.plan ?? "—"}{p.billing_interval ? ` · ${intervalName(p.billing_interval)}` : ""}</td><td>{billingPrice(p.amount_minor, p.currency)} <small className={styles.muted}>{p.currency}</small></td>
          <td><span className={`${styles.badge} ${tone(p.status)}`}>{displayLabel(p.status)}</span>{p.status === "FAILED" && p.failure_reason ? <small className={styles.muted}> {p.failure_reason}</small> : null}</td><td>{p.provider}</td></tr>)}
      </tbody></table></div> : <p className={styles.muted}>No payments yet. They appear here as soon as you start a checkout.</p>}
    </section>

    <section className={styles.card} aria-labelledby="invoices"><div className={styles.cardHead}><h2 id="invoices">Invoices</h2></div>
      {billing.invoicesFailure ? <p role="alert">{billing.invoicesFailure}</p> : billing.invoices.length ? <div className={styles.tableWrap}><table><thead><tr><th>Invoice</th><th>Issued</th><th>Billing</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>
        {billing.invoices.map(i => <tr key={i.id}><td>{i.number}</td><td>{date(i.issue_date)}</td><td>{intervalName(i.billing_interval)}</td><td>{billingPrice(i.total_minor, i.currency)}</td><td>{billingPrice(i.amount_paid_minor, i.currency)}</td><td><span className={`${styles.badge} ${tone(i.status)}`}>{displayLabel(i.status)}</span></td></tr>)}
      </tbody></table></div> : <p className={styles.muted}>No invoices yet. One is created when you choose Subscribe now.</p>}
    </section>

    {current && ["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED"].includes(current.status) && <section className={`${styles.card} ${styles.manage}`} aria-labelledby="manage"><h2 id="manage" style={{ margin: 0, fontSize: 18 }}>Manage subscription</h2>
      <p className={styles.muted} style={{ margin: 0 }}>Upgrades are charged now (prorated). Downgrades and monthly/yearly switches take effect at your next renewal. You can cancel at any time.</p>
      <details><summary>Cancel subscription</summary><form action={cancelSubscription}><p className={styles.muted} style={{ margin: 0 }}>Cancellation takes effect immediately. Sales, receipts and refunds stay available. Paid invoices are not refunded automatically.</p>
        <label><input type="checkbox" name="confirm" required /> I understand that access to restricted features ends immediately.</label><button className="button" type="submit">Cancel subscription</button></form></details>
    </section>}
  </main>;
}
