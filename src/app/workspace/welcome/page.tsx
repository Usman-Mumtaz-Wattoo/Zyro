import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarClock, CreditCard, ShieldCheck } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { remainingTrialDays } from "@/features/subscriptions/model";
import { displayLabel } from "@/features/subscriptions/billing-model";
import styles from "@/features/subscriptions/billing-ui.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Welcome to ZYRO" };
const date = (v: string) => new Intl.DateTimeFormat("en-PK", { dateStyle: "long", timeZone: "Asia/Karachi" }).format(new Date(v));

export default async function Welcome() {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") redirect("/workspace");
  const { data: sub } = await client.from("organization_subscriptions").select("status,trial_start,trial_end,subscription_plans!plan_id(name)").eq("organization_id", organizationId).maybeSingle();
  const plan = Array.isArray(sub?.subscription_plans) ? sub.subscription_plans[0] : sub?.subscription_plans;
  const trial = sub?.status === "TRIALING" && sub.trial_start && sub.trial_end;
  return <main className={`workspace workspace-panel ${styles.page}`}>
    <header className={styles.head}><span className="eyebrow">WELCOME</span><h1>Your business is ready.</h1>
      <p>{trial ? "Here is how your free trial works." : "Choose a plan to start using ZYRO."}</p></header>
    {trial ? <section className={styles.card} aria-labelledby="trial">
      <div className={styles.cardHead}><h2 id="trial">{plan?.name ?? "Starter"} free trial</h2><span className={`${styles.badge} ${styles.warn}`}>{remainingTrialDays(sub.trial_end!)} days left</span></div>
      <dl className={styles.facts}><div><dt>Trial started</dt><dd>{date(sub.trial_start!)}</dd></div><div><dt>Trial ends</dt><dd>{date(sub.trial_end!)}</dd></div><div><dt>Status</dt><dd>{displayLabel(sub.status)}</dd></div></dl>
      <ul style={{ listStyle: "none", padding: 0, margin: "20px 0 0", display: "grid", gap: 12 }}>
        <li style={{ display: "flex", gap: 10 }}><ShieldCheck size={18} aria-hidden="true" /> You are not charged to start the trial, and nothing renews automatically.</li>
        <li style={{ display: "flex", gap: 10 }}><CalendarClock size={18} aria-hidden="true" /> When the trial ends, restricted features pause until you subscribe. Your sales records stay.</li>
        <li style={{ display: "flex", gap: 10 }}><CreditCard size={18} aria-hidden="true" /> Subscribe any time from Billing: pick a plan, pay on Safepay, and your plan starts once payment is confirmed.</li>
      </ul>
      <div className={styles.callout}><p>Ready to look around?</p><span style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Link className="button" href="/workspace">Go to dashboard</Link><Link className="button secondary" href="/workspace/billing">View plans &amp; billing</Link></span></div>
    </section> : <section className={styles.card}><p className={styles.muted}>No trial is active for this business.</p><div className={styles.callout}><p>Pick a plan to continue.</p><Link className="button" href="/workspace/billing">View plans &amp; billing</Link></div></section>}
  </main>;
}
