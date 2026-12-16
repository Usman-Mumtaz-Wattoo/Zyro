import type { Status } from "./model";
export type PlanFeature = { feature: string; enabled: boolean; limit_value: number | null };
export type BillingPlan = { id: string; code: string | null; name: string; description: string; active: boolean; visibility: "PUBLIC" | "HIDDEN"; archived_at: string | null; plan_type: "FREE" | "PAID"; currency: string; monthly_price_minor: number | string | null; yearly_price_minor: number | string | null; plan_features: PlanFeature[] };
export type BillingSubscription = { organization_id: string; status: Status; billing_interval: "FREE" | "MONTHLY" | "YEARLY"; trial_start: string | null; trial_end: string | null; period_start: string | null; period_end: string | null; renewal_at: string | null; cancelled_at: string | null; price_minor?: number | string | null; pending_plan_id?: string | null; pending_interval?: string | null; subscription_plans: BillingPlan | null };
export type BillingEvent = { id: number | string; organization_id: string; event: string; previous_status: string | null; status: string; created_at: string };
export type BillingPayment = { id: string; date: string; reference: string | null; invoice_number: string | null; invoice_status?: string; plan: string | null; billing_interval: string | null; amount_minor: number | string; currency: string; status: string; provider: string; failure_reason: string | null };

export function paymentNeedsConfirmation(payment: Pick<BillingPayment, "status" | "date" | "invoice_status">, now = Date.now()) {
  const age = now - Date.parse(payment.date);
  return ["PENDING", "PROCESSING"].includes(payment.status) && payment.invoice_status !== "VOID" && age < 86400000;
}
export const statusGuidance: Record<Status, string> = {
  TRIALING: "Your business is using its trial with the features included in your assigned plan.",
  ACTIVE: "Your subscription is active with the features included in your assigned plan.",
  PAST_DUE: "Your renewal requires attention. A configured grace period may allow temporary access; contact ZYRO to resolve payment.",
  PAUSED: "Your subscription is paused. Restricted operations are unavailable until it is resumed.",
  CANCELLED: "Your subscription was cancelled with immediate effect. Restricted operations are unavailable.",
  SUSPENDED: "Access to restricted operations has been suspended. Contact ZYRO for assistance.",
  EXPIRED: "Your subscription period has ended. Contact ZYRO to discuss renewal.",
};
export function deadlinePassed(subscription: BillingSubscription, now = Date.now()) {
  if (subscription.billing_interval === "FREE") return false;
  const end = subscription.status === "TRIALING" ? subscription.trial_end : subscription.status === "ACTIVE" ? subscription.period_end : null;
  return end !== null && Date.parse(end) <= now;
}
export function subscriptionGuidance(subscription: BillingSubscription) {
  if (subscription.billing_interval === "FREE") {
    return subscription.status === "ACTIVE" ? "Free plan — no scheduled expiry or renewal" : statusGuidance[subscription.status];
  }
  return statusGuidance[subscription.status];
}
export function billingPrice(minor: number | string | null, currency: string) {
  if (minor === null) return "Price not published";
  const amount = Number(minor);
  if (!Number.isSafeInteger(amount) || amount < 0) return "Price unavailable";
  try {
    // PKR minor units are paisa; locale display precision can default to whole rupees.
    const formatter = new Intl.NumberFormat("en-PK", { style: "currency", currency, currencyDisplay: "code", ...(currency === "PKR" ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {}) });
    const digits = formatter.resolvedOptions().maximumFractionDigits ?? 2;
    return formatter.format(amount / 10 ** digits);
  } catch { return "Price unavailable"; }
}
export function capacity(used: number | null, feature: PlanFeature | undefined) {
  if (used === null) return { label: "Usage unavailable", percent: null };
  if (!feature) return { label: "No assigned limit", percent: null };
  if (!feature.enabled) return { label: "Not included in your plan", percent: null };
  if (feature.limit_value === null) return { label: "Unlimited", percent: null };
  const limit = feature.limit_value;
  return { label: used > limit ? `${used - limit} above the limit of ${limit}` : `${limit - used} remaining of ${limit}`, percent: limit === 0 ? 100 : Math.min(100, used / limit * 100) };
}
export function billingPage(value: string | string[] | undefined) {
  return typeof value === "string" && /^\d{1,5}$/.test(value) ? Math.max(1, Number(value)) : 1;
}
export function displayLabel(value: string) {
  return value.toLowerCase().replaceAll("_", " ").replace(/^./, letter => letter.toUpperCase());
}

export type PlanAction = { kind: "current" | "scheduled" | "subscribe" | "change" | "contact"; label: string; note: string };
const shortDate = (value: string) => new Intl.DateTimeFormat("en-PK", { dateStyle: "medium", timeZone: "Asia/Karachi" }).format(new Date(value));
/** What a plan card may offer for the business's current subscription. The database still enforces every rule. */
export function planAction(sub: BillingSubscription | null, plan: Pick<BillingPlan, "id" | "monthly_price_minor" | "yearly_price_minor">, interval: "MONTHLY" | "YEARLY", now = Date.now()): PlanAction {
  const paidActive = Boolean(sub && sub.status === "ACTIVE" && sub.billing_interval !== "FREE" && sub.period_end && Date.parse(sub.period_end) > now);
  if (sub && paidActive) {
    if (sub.subscription_plans?.id === plan.id && sub.billing_interval === interval) return { kind: "current", label: "Current plan", note: "Your subscription is active." };
    if (sub.pending_plan_id === plan.id && sub.pending_interval === interval) return { kind: "scheduled", label: "Scheduled", note: `Starts at your next renewal on ${shortDate(sub.period_end!)}.` };
    const end = shortDate(sub.period_end!);
    const current = sub.subscription_plans;
    const currentPrice = Number(sub.price_minor ?? (sub.billing_interval === "YEARLY" ? current?.yearly_price_minor : current?.monthly_price_minor));
    const targetPrice = Number(interval === "YEARLY" ? plan.yearly_price_minor : plan.monthly_price_minor);
    if (interval !== sub.billing_interval) {
      const same = sub.subscription_plans?.id === plan.id;
      return { kind: "change", label: same ? `Switch to ${interval === "YEARLY" ? "yearly" : "monthly"} billing` : "Change at renewal", note: `Takes effect at your next renewal on ${end}. You keep your current plan until then.` };
    }
    if (Number.isFinite(currentPrice) && targetPrice > currentPrice) return { kind: "change", label: "Upgrade now", note: "Pay the prorated difference today. Your plan upgrades as soon as Safepay confirms the payment." };
    return { kind: "change", label: "Downgrade at renewal", note: `Takes effect on ${end}. You keep your current plan until then. No refund for the current period.` };
  }
  if (sub && (sub.status === "PAUSED" || sub.status === "SUSPENDED")) return { kind: "contact", label: "Contact ZYRO", note: "This subscription needs ZYRO to review it before it can change." };
  return { kind: "subscribe", label: "Subscribe now", note: "You pay on Safepay's secure page. Your plan starts only after Safepay confirms the payment." };
}
export function yearlySavings(monthly: number | string | null, yearly: number | string | null) {
  if (monthly === null || yearly === null) return 0;
  const saved = Number(monthly) * 12 - Number(yearly);
  return Number.isSafeInteger(saved) && saved > 0 ? saved : 0;
}

export type BannerRow = { status: string; billing_interval: string; trial_end: string | null; period_end: string | null } | null;
/** Owner-facing status strip content. Informational only: the database enforces access. */
export function bannerState(s: BannerRow, now = Date.now()): { tone: "warn" | "bad"; kind: "trial" | "ended"; text: string; trialDays?: number; trialEnd?: string } | null {
  if (!s) return null;
  const ended = (v: string | null) => v !== null && Date.parse(v) <= now;
  if (s.status === "TRIALING" && s.trial_end) {
    if (ended(s.trial_end)) return { tone: "bad", kind: "ended", text: "Your free trial has ended. Subscribe to keep using ZYRO." };
    const days = Math.max(0, Math.ceil((Date.parse(s.trial_end) - now) / 86400000));
    return { tone: "warn", kind: "trial", text: "", trialDays: days, trialEnd: s.trial_end };
  }
  if (s.status === "ACTIVE" && s.billing_interval !== "FREE" && ended(s.period_end)) return { tone: "bad", kind: "ended", text: "Your subscription period has ended. Renew to keep using ZYRO." };
  if (s.status === "PAST_DUE") return { tone: "bad", kind: "ended", text: "A payment is overdue. Pay to avoid losing access." };
  if (["CANCELLED", "EXPIRED", "SUSPENDED", "PAUSED"].includes(s.status)) return { tone: "bad", kind: "ended", text: `Your subscription is ${s.status.toLowerCase()}. Open Billing to see your options.` };
  return null;
}
