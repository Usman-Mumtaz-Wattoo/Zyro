import Link from "next/link";
import { CreditCard } from "lucide-react";
import { readBilling } from "@/features/subscriptions/billing-read";
import { billingPage, billingPrice, capacity, deadlinePassed, displayLabel, subscriptionGuidance } from "@/features/subscriptions/billing-model";
import { remainingTrialDays } from "@/features/subscriptions/model";
import styles from "@/features/subscriptions/billing.module.css";
import { cancelSubscription, requestCheckout } from "@/features/subscriptions/checkout-actions";
import { pricingIntent } from "@/features/subscriptions/pricing-intent";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";
export const metadata = { title: "Billing and subscription" };
const date = (value: string | null) => value ? new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }).format(new Date(value)) : "Not scheduled";

export default async function SubscriptionPage({ searchParams }: { searchParams: Promise<{ history?: string; plans?: string }> }) {
  const query = await searchParams;
  const historyPage = billingPage(query.history), plansPage = billingPage(query.plans);
  const billing = await readBilling(historyPage, plansPage);
  const intentCookie = (await cookies()).get("zyro_pricing_intent")?.value;
  const [intentPlan, intentInterval] = intentCookie?.split(":") ?? [];
  const intent = pricingIntent(intentPlan, intentInterval);
  const current = billing.subscription;
  const plan = current?.subscription_plans;
  const expired = current ? deadlinePassed(current) : false;
  const link = (history: number, plans: number) => `?history=${history}&plans=${plans}`;
  return <main className={`workspace workspace-panel ${styles.portal}`}>
    <header className={styles.header}><div><Link className="eyebrow" href="/workspace/settings">Business settings</Link><h1>Billing &amp; subscription</h1><p>Your plan, business usage and subscription history.</p></div><CreditCard size={34} aria-hidden="true"/></header>
    <section className={styles.overview} aria-labelledby="current-plan">
      <div className={styles.topline}><h2 id="current-plan">{plan?.name ?? "Current subscription"}</h2>{current && <span className={styles.badge}>{displayLabel(current.status)}</span>}</div>
      {billing.subscriptionError ? <p role="status">{billing.subscriptionFailure}</p> : !current ? <p>Your business has not been enrolled in a plan. Existing businesses retain their previous access; new businesses must start a Starter trial or purchase a paid subscription.</p> : <>
        <p>{expired ? "Your recorded subscription period has ended. Restricted operations are unavailable, even while the recorded status awaits its expiration update." : subscriptionGuidance(current)}</p>
        <dl className={styles.details}>
          <div><dt>Billing interval</dt><dd>{current.billing_interval === "FREE" ? "Free — no billing interval" : displayLabel(current.billing_interval)}</dd></div>
          {current.billing_interval !== "FREE" && <>
            {current.trial_start && <div><dt>Trial started</dt><dd>{date(current.trial_start)}</dd></div>}{current.trial_end && <div><dt>Trial ends</dt><dd>{date(current.trial_end)}</dd></div>}
            <div><dt>Billing period starts</dt><dd>{current.period_start ? date(current.period_start) : "Not recorded"}</dd></div><div><dt>Billing period ends</dt><dd>{current.period_end ? date(current.period_end) : "Not recorded"}</dd></div>
            <div><dt>Recorded renewal date</dt><dd>{date(current.renewal_at)}</dd></div>
          </>}
          {current.cancelled_at && <div><dt>Cancelled</dt><dd>{date(current.cancelled_at)}</dd></div>}
        </dl>
        {current.status === "TRIALING" && current.trial_end && !expired && <p className={styles.notice}>{remainingTrialDays(current.trial_end)} days remaining in your trial. No automatic charge is scheduled.</p>}
      </>}
      <p className={styles.notice}>{current?.billing_interval === "FREE" ? "Contact ZYRO for plan or account assistance. Cancellation takes effect immediately. Historical sales, receipts and refunds remain available." : "Contact ZYRO for renewal or cancellation assistance. Cancellation takes effect immediately. Historical sales, receipts and refunds remain available."}</p>
      {current?.billing_interval !== "FREE" && <small>Dates are shown in Pakistan time. A recorded renewal date does not authorize an automatic charge.</small>}
      {current && ["TRIALING", "ACTIVE", "PAST_DUE", "PAUSED"].includes(current.status) && <details className={styles.notice}><summary>Cancel subscription</summary><p>Cancellation takes effect immediately. Your business keeps its historical records. It does not automatically refund a paid invoice.</p><form action={cancelSubscription}><label><input type="checkbox" name="confirm" required/> I understand that access to restricted features ends immediately.</label><button className="button" type="submit">Cancel now</button></form></details>}
    </section>
    <section aria-labelledby="usage"><h2 id="usage">Usage &amp; limits</h2><p className="muted">Active resources across your business. Staff usage includes the owner.</p>
      <div className={styles.usage}>{Object.entries(billing.usage).map(([key, used]) => {
        const feature = plan?.plan_features.find(feature => feature.feature === key) ?? (plan ? { feature: key, enabled: false, limit_value: null } : undefined);
        const metric = (billing.subscriptionError || (current && !plan)) ? { label: "Limits unavailable", percent: null } : capacity(used, feature);
        return <article key={key}><h3>{displayLabel(key)}</h3><strong>{used === null ? "Unavailable" : used.toLocaleString("en-PK")}</strong><p>{metric.label}</p>{metric.percent !== null && <progress max={100} value={metric.percent} aria-label={`${key} capacity used`}/>}</article>;
      })}</div>
      {current && <p className="muted">Capacity reflects your assigned plan. Subscription status determines whether new operations are available.</p>}
      {plan && <p className="muted">Included capabilities: {plan.plan_features.filter(feature => feature.enabled && !["branches", "staff", "products"].includes(feature.feature)).map(feature => displayLabel(feature.feature)).join(", ") || "None configured"}.</p>}
    </section>
    <section aria-labelledby="plans"><div className={styles.topline}><h2 id="plans">Available plans</h2><span className="muted">Paid activation requires confirmed payment; live checkout is not configured</span></div>
      {intent && <p className={styles.notice}>Selected {displayLabel(intent.plan)} with {intent.interval} billing. Request an invoice below to proceed; no subscription starts until payment is verified.</p>}
      {billing.plansError ? <p role="status">{billing.plansFailure}</p> : !billing.plans.length ? <p>{plansPage === 1 ? "ZYRO has not published subscription plans yet. Plans will appear here after the platform owner configures them." : "No published plans on this page."}</p> : <div className={styles.plans}>{billing.plans.map(item => <article className={styles.plan} key={item.id}>
        <div className={styles.topline}><h3>{item.name}</h3><span className={styles.badge}>{item.id === plan?.id ? "Current plan" : "Available"}</span></div>{item.description && <p>{item.description}</p>}
        {item.plan_type === "FREE" ? <p className={styles.prices}><strong>Free — no scheduled expiry or renewal</strong></p> : <div className={styles.prices}><div><small>Monthly · {item.currency}</small><strong>{billingPrice(item.monthly_price_minor, item.currency)}</strong></div><div><small>Yearly · {item.currency}</small><strong>{billingPrice(item.yearly_price_minor, item.currency)}</strong></div></div>}
        <ul>{item.plan_features.filter(feature => feature.enabled).map(feature => <li key={feature.feature}>{displayLabel(feature.feature)}{feature.limit_value !== null ? ` — up to ${feature.limit_value}` : ["branches", "staff", "products"].includes(feature.feature) ? " — unlimited" : ""}</li>)}</ul>
        {item.plan_type === "PAID" && <form action={requestCheckout}><input type="hidden" name="plan" value={item.id}/><label>Request an invoice for <select name="interval" defaultValue={intent?.plan === item.code && intent.interval === "yearly" ? "YEARLY" : "MONTHLY"}><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select></label><button type="submit" className="button">Request subscription invoice</button></form>}
        {!item.plan_features.some(feature => feature.enabled) && <p>Included features have not been published.</p>}
      </article>)}</div>}
      {!billing.plansError && <nav className={styles.pagination} aria-label="Plan pages">{plansPage > 1 && <Link href={link(historyPage, plansPage - 1)}>Previous plans</Link>}{billing.morePlans && <Link href={link(historyPage, plansPage + 1)}>More plans</Link>}</nav>}
    </section>
    <section className={styles.panel} aria-labelledby="invoices"><h2 id="invoices">Subscription invoices</h2><p className="muted">Only an independently verified payment activates a paid plan. Requesting or viewing an invoice does not grant access.</p>
      {billing.invoicesFailure ? <p role="alert">{billing.invoicesFailure}</p> : billing.invoices.length ? <div className="table-wrap"><table><thead><tr><th>Invoice</th><th>Issued</th><th>Billing</th><th>Total</th><th>Paid</th><th>Status</th></tr></thead><tbody>{billing.invoices.map(inv => <tr key={inv.id}><td>{inv.number}</td><td>{date(inv.issue_date)}</td><td>{displayLabel(inv.billing_interval)}</td><td>{billingPrice(inv.total_minor, inv.currency)}</td><td>{billingPrice(inv.amount_paid_minor, inv.currency)}</td><td>{displayLabel(inv.status)}</td></tr>)}</tbody></table></div> : <p>No subscription invoices have been issued for this business.</p>}
    </section>
    <section className={styles.panel} aria-labelledby="history"><h2 id="history">Subscription history</h2>
      {billing.eventsError ? <p role="status">{billing.eventsFailure}</p> : !billing.events.length ? <p>No subscription events on this page.</p> : <div className="table-wrap"><table><thead><tr><th>Event</th><th>Date · Pakistan time</th><th>Previous status</th><th>Status</th></tr></thead><tbody>{billing.events.map(event => <tr key={event.id}><td>{displayLabel(event.event)}</td><td>{date(event.created_at)}</td><td>{event.previous_status ? displayLabel(event.previous_status) : "—"}</td><td>{displayLabel(event.status)}</td></tr>)}</tbody></table></div>}
      {!billing.eventsError && <nav className={styles.pagination} aria-label="History pages">{historyPage > 1 && <Link href={link(historyPage - 1, plansPage)}>Newer events</Link>}{billing.moreEvents && <Link href={link(historyPage + 1, plansPage)}>Older events</Link>}</nav>}
    </section>
  </main>;
}
