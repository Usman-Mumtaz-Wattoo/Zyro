import type { Status } from "./model";
export type PlanFeature = { feature: string; enabled: boolean; limit_value: number | null };
export type BillingPlan = { id: string; code: string | null; name: string; description: string; active: boolean; visibility: "PUBLIC" | "HIDDEN"; archived_at: string | null; plan_type: "FREE" | "PAID"; currency: string; monthly_price_minor: number | string | null; yearly_price_minor: number | string | null; plan_features: PlanFeature[] };
export type BillingSubscription = { organization_id: string; status: Status; billing_interval: "FREE" | "MONTHLY" | "YEARLY"; trial_start: string | null; trial_end: string | null; period_start: string | null; period_end: string | null; renewal_at: string | null; cancelled_at: string | null; subscription_plans: BillingPlan | null };
export type BillingEvent = { id: number | string; organization_id: string; event: string; previous_status: string | null; status: string; created_at: string };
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
