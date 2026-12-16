"use client";
import { useActionState, useState } from "react";
import { Check } from "lucide-react";
import type { BillingPlan, BillingSubscription } from "./billing-model";
import { billingPrice, displayLabel, planAction, yearlySavings } from "./billing-model";
import { changePlan, startCheckout, startTrial, type CheckoutState } from "./checkout-actions";
import { company } from "@/features/site/company";
import styles from "./billing-ui.module.css";

const unlimited = ["branches", "staff", "products"];
const featureText = (f: BillingPlan["plan_features"][number]) => f.feature === "branches" && f.limit_value === 1 ? "1 Branch" : `${f.feature === "pos" ? "POS Terminal" : displayLabel(f.feature)}${f.limit_value !== null ? ` - up to ${f.limit_value}` : unlimited.includes(f.feature) ? " - unlimited" : ""}`;

function SubscribeForm({ planId, interval, label, change }: { planId: string; interval: "MONTHLY" | "YEARLY"; label: string; change: boolean }) {
  const [state, action, pending] = useActionState<CheckoutState, FormData>(change ? changePlan : startCheckout, {});
  return <form action={action} className={styles.cta}>
    <input type="hidden" name="plan" value={planId} /><input type="hidden" name="interval" value={interval} />
    <button className="button" type="submit" disabled={pending}>{pending ? "Working…" : label}</button>
    {state.error && <p role="alert" className={styles.error}>{state.error}</p>}
  </form>;
}

export function PlanGrid({ plans, subscription, trialEligible, trialDays, intent }: {
  plans: BillingPlan[]; subscription: BillingSubscription | null; trialEligible: boolean; trialDays: number | null;
  intent: { plan: string; interval: "monthly" | "yearly" } | null;
}) {
  const [interval, setInterval] = useState<"MONTHLY" | "YEARLY">(intent?.interval === "yearly" ? "YEARLY" : "MONTHLY");
  const current = subscription?.subscription_plans?.id ?? null;
  return <div>
    <div className={styles.toggle} role="group" aria-label="Billing period">
      <button type="button" aria-pressed={interval === "MONTHLY"} onClick={() => setInterval("MONTHLY")}>Monthly</button>
      <button type="button" aria-pressed={interval === "YEARLY"} onClick={() => setInterval("YEARLY")}>Yearly</button>
    </div>
    <div className={styles.planGrid}>{plans.map(plan => {
      const price = interval === "MONTHLY" ? plan.monthly_price_minor : plan.yearly_price_minor;
      const saved = yearlySavings(plan.monthly_price_minor, plan.yearly_price_minor);
      const action = planAction(subscription, plan, interval);
      const trialing = subscription?.status === "TRIALING" && plan.id === current;
      const highlighted = !current && intent?.plan === plan.code;
      return <article key={plan.id} className={`${styles.planCard} ${plan.id === current ? styles.isCurrent : ""} ${highlighted ? styles.isIntent : ""}`}>
        <header><h3>{plan.name}</h3>{plan.id === current ? <span className={styles.pill}>{trialing ? "Your trial plan" : "Current plan"}</span> : highlighted ? <span className={styles.pill}>Selected</span> : null}</header>
        {plan.description && <p className={styles.planDesc}>{plan.description}</p>}
        <div className={styles.price}><strong>{billingPrice(price, plan.currency)}</strong><span>/ {interval === "MONTHLY" ? "month" : "year"}</span></div>
        <p className={styles.saving}>{interval === "YEARLY" ? (saved > 0 ? `Save ${billingPrice(saved, plan.currency)} compared with 12 monthly payments` : "Billed once a year") : (saved > 0 ? `Yearly billing saves ${billingPrice(saved, plan.currency)}` : "Billed every month")}</p>
        <ul>{plan.plan_features.filter(f => f.enabled).map(f => <li key={f.feature}><Check size={15} aria-hidden="true" />{featureText(f)}</li>)}</ul>
        <div className={styles.actions}>
          {(action.kind === "subscribe" || action.kind === "change") && <SubscribeForm planId={plan.id} interval={interval} label={action.label} change={action.kind === "change"} />}
          {(action.kind === "current" || action.kind === "scheduled") && <button className="button secondary" type="button" disabled>{action.label}</button>}
          {action.kind === "contact" && <a className="button secondary" href={`mailto:${company.email}?subject=${encodeURIComponent("Change my ZYRO plan")}`}>{action.label}</a>}
          {plan.code === "starter" && trialEligible && trialDays && <form action={startTrial}><button className="button secondary" type="submit">Start {trialDays}-day free trial</button></form>}
        </div>
        <small>{plan.code === "starter" && trialEligible && trialDays ? `Verify a card for Rs. 0 via Safepay to start your free trial. ` : ""}{action.note}</small>
      </article>;
    })}</div>
  </div>;
}
