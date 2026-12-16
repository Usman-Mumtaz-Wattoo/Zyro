"use client";
import { useState } from "react";
import Link from "next/link";
import type { PublicPlan } from "./public-pricing";
import styles from "./pricing-cards.module.css";

const labels: Record<string, string> = { pos: "Point of sale and checkout", catalog: "Product catalog", inventory: "Stock management", purchasing: "Purchase orders and suppliers", branches: "Branches", staff: "Staff accounts", products: "Products", monthly_invoices: "Sales invoices per month" };
export function annualSavings(monthly: number, yearly: number) { return Math.max(0, monthly * 12 - yearly); }
const money = (minor: number, currency: string) => new Intl.NumberFormat("en-PK", { style: "currency", currency, maximumFractionDigits: 0 }).format(minor / 100);

export function PricingCards({ plans, configured }: { plans: PublicPlan[]; configured: boolean }) {
  const [interval, setInterval] = useState<"monthly" | "yearly">("monthly");
  return <section id="pricing" className={styles.section} aria-labelledby="pricing-title">
    <div className={styles.heading}><span className={styles.kicker}>Plans &amp; pricing</span><h2 id="pricing-title">Choose the right counter for your business.</h2><p>One business per subscription. Prices and limits are updated from the published ZYRO catalog.</p>
      <div className={styles.toggle} role="group" aria-label="Billing period"><button type="button" aria-pressed={interval === "monthly"} onClick={() => setInterval("monthly")}>Monthly</button><button type="button" aria-pressed={interval === "yearly"} onClick={() => setInterval("yearly")}>Yearly</button></div></div>
    <div className={styles.cards}>{plans.map(plan => {
      const amount = interval === "monthly" ? plan.monthly_price_minor : plan.yearly_price_minor;
      const savings = annualSavings(plan.monthly_price_minor, plan.yearly_price_minor);
      const starter = plan.trial_days !== null;
      return <article key={plan.id} className={`${styles.card} ${plan.recommended ? styles.featured : ""}`}>
        {plan.recommended && <span className={styles.badge}>RECOMMENDED</span>}
        <h3>{plan.name}</h3><p className={styles.description}>{plan.description}</p>
        <div className={styles.price}><strong>{money(amount, plan.currency)}</strong><span> / {interval === "monthly" ? "month" : "year"}</span></div>
        <p className={styles.annual}>{interval === "yearly" && savings > 0 ? `Save ${money(savings, plan.currency)} compared with monthly billing` : "Billed at the selected interval"}</p>
        {starter && <p className={styles.trial}>{plan.trial_days}-day free trial · Rs. 0 card verification</p>}
        {configured ? <Link className={styles.cta} href={`/pricing/select?plan=${encodeURIComponent(plan.code ?? plan.id)}&interval=${interval}`}>{starter ? "Start free trial" : `Choose ${plan.name}`}</Link> : <span className={styles.unavailable}>Registration is temporarily unavailable</span>}
        <ul>{plan.features.map(f => <li key={f.feature}>{f.limit === 1 && f.feature === "branches" ? "1 Branch" : f.limit !== null ? `Up to ${f.limit} ${labels[f.feature] ?? f.feature}` : ["branches","staff","products"].includes(f.feature) ? `Unlimited ${labels[f.feature] ?? f.feature}` : labels[f.feature] ?? f.feature}</li>)}</ul>
      </article>;
    })}</div>
    <p className={styles.note}>Prices exclude any applicable tax, which appears on your invoice. {plans.find(plan => plan.code === "starter")?.trial_days ? `The Starter trial ends after ${plans.find(plan => plan.code === "starter")?.trial_days} days. ` : ""}There is no permanent free plan. A confirmed payment is required for paid access; no automatic charge is made.</p>
  </section>;
}
