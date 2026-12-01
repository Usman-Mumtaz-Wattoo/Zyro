export function pricingIntent(plan: unknown, interval: unknown) {
  if (typeof plan !== "string" || typeof interval !== "string") return null;
  if (!["starter", "professional", "enterprise"].includes(plan) || !["monthly", "yearly"].includes(interval)) return null;
  return { plan, interval: interval as "monthly" | "yearly" };
}
