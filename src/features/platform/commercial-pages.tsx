import Link from "next/link";
import { requireOwner } from "./access";
import styles from "./commercial-pages.module.css";

export async function PlatformSettings() {
  const { client, user } = await requireOwner();
  const [{ data: trial, error: trialError }, { count: planCount, error: planError }] = await Promise.all([
    client.from("trial_configuration").select("duration_days,enabled,plan_id").maybeSingle(),
    client.from("subscription_plans").select("id", { count: "exact", head: true }),
  ]);
  return <div className={styles.stack}>
    <p>Platform-wide controls and security details for the verified ZYRO owner account.</p>
    <div className={styles.grid}>
      <article className={styles.card}><span className={styles.eyebrow}>Owner account</span>
        <h2>Protected access</h2><p>{user.email}</p><p>Verified identity and an AAL2 session are required on every platform-admin request.</p>
        <Link href="/platform-admin/users">Inspect accounts →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Business trials</span><h2>{trialError ? "Unavailable" : trial ? trial.enabled ? "Enrollment enabled" : "Enrollment disabled" : "Configuration missing"}</h2>
        <p>{trialError ? "Trial configuration could not be loaded." : trial ? `${trial.duration_days} day trial · ${trial.plan_id ? "plan selected" : "no plan selected"}. Existing businesses are not automatically enrolled.` : "Set up the trial configuration before using trials."}</p>
        <Link href="/platform-admin/trial-configuration">Manage trial rules →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Global plans</span><h2>{planError ? "Unavailable" : `${planCount ?? 0} configured`}</h2>
        <p>Prices, feature switches and capacity limits are managed in the plan editor. No pricing is generated automatically.</p>
        <Link href="/platform-admin/plans-and-pricing">Manage plans →</Link></article>
    </div>
    <p className={styles.note}>SMTP, Auth redirect URLs, API secrets, backups and scheduled jobs are managed outside this application. This page does not expose their credentials.</p>
  </div>;
}

export async function PlatformOverview() {
  const { client } = await requireOwner();
  const [businesses, subscriptions, plans, activity] = await Promise.all([
    client.rpc("platform_business_directory", { p_search: "", p_organization: null, p_limit: 1, p_offset: 0 }),
    client.from("organization_subscriptions").select("organization_id", { count: "exact", head: true }),
    client.from("subscription_plans").select("id", { count: "exact", head: true }),
    client.rpc("platform_activity", { p_search: "", p_limit: 1, p_offset: 0 }),
  ]);
  const count = (value: unknown, failed: boolean) => failed || typeof value !== "number" ? "Unavailable" : value.toLocaleString("en-PK");
  return <div className={styles.stack}>
    <p>Live platform records for the verified ZYRO owner. Financial totals are withheld until subscription payments are independently verified.</p>
    <div className={styles.grid}>
      <article className={styles.card}><span className={styles.eyebrow}>Registered businesses</span><h2>{count(businesses.data?.total, !!businesses.error)}</h2><p>Actual tenant businesses in this project.</p><Link href="/platform-admin/businesses">Open directory →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Assigned subscriptions</span><h2>{count(subscriptions.count, !!subscriptions.error)}</h2><p>Free, trial and paid subscriptions are counted once per business.</p><Link href="/platform-admin/subscriptions">View subscriptions →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Configured plans</span><h2>{count(plans.count, !!plans.error)}</h2><p>No plan names or commercial prices are added automatically.</p><Link href="/platform-admin/plans-and-pricing">Manage plans →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Recorded activity</span><h2>{count(activity.data?.total, !!activity.error)}</h2><p>Historical business operations and subsequent platform changes.</p><Link href="/platform-admin/audit-logs">Review audit logs →</Link></article>
    </div>
  </div>;
}

export async function PlatformFinance({ section }: { section: "invoices" | "revenue-analytics" }) {
  const { client } = await requireOwner();
  const [{ count: paidCount, error: subscriptionsError }, { data: reports, error: reportsError }] = await Promise.all([
    client.from("organization_subscriptions").select("organization_id", { count: "exact", head: true }).in("billing_interval", ["MONTHLY", "YEARLY"]),
    client.rpc("platform_payment_reports", { p_search: "", p_limit: 1, p_offset: 0 }),
  ]);
  const isInvoice = section === "invoices";
  return <div className={styles.stack}>
    <p>{isInvoice ? "ZYRO subscription invoices must be issued from an actual verified billing transaction, with a unique number and a permanent document record." : "Financial reporting requires independently verified subscription settlements and properly issued billing records."}</p>
    <div className={styles.grid}>
      <article className={styles.card}><span className={styles.eyebrow}>{isInvoice ? "Invoice registry" : "Verified revenue"}</span>
        <h2>{isInvoice ? "Issuance unavailable" : "Not measurable yet"}</h2>
        <p>{isInvoice ? "There is no ZYRO subscription-invoice model or issuance process yet. POS receipts belong to tenant businesses and are never presented here as ZYRO invoices." : "Reported external payments have no verified settlement signal. They cannot be counted as received revenue."}</p></article>
      <article className={styles.card}><span className={styles.eyebrow}>Assigned paid intervals</span>
        <h2>{subscriptionsError ? "Unavailable" : `${paidCount ?? 0} subscriptions`}</h2>
        <p>A monthly or yearly interval is a subscription setting, not proof of payment.</p>
        <Link href="/platform-admin/subscriptions">View subscriptions →</Link></article>
      <article className={styles.card}><span className={styles.eyebrow}>Manual payment reports</span>
        <h2>{reportsError || typeof reports?.total !== "number" ? "Unavailable" : `${reports.total} reports`}</h2>
        <p>Owner-entered records are marked unverified. They never activate a plan or become invoices.</p>
        <Link href="/platform-admin/payments">View reports →</Link></article>
    </div>
    <div className={styles.note}><strong>Required before {isInvoice ? "issuing billing invoices" : "reporting revenue"}</strong>
      <p>Implement a verified payment or settlement workflow, record the resulting billing transaction, and reconcile its subscription and invoice references. No sample invoices, amounts or revenue are shown.</p></div>
  </div>;
}
