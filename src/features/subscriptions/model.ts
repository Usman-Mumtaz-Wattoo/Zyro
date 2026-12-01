import { z } from "zod";

export const features = ["pos", "catalog", "inventory", "purchasing", "branches", "staff", "products"] as const;
export const planTypes = ["PAID"] as const;
export type PlanType = typeof planTypes[number];
export const planSchema = z.object({
  name: z.string().trim().min(1).max(120), description: z.string().max(2000),
  planType: z.enum(planTypes).default("PAID"),
  monthly: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
  yearly: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable(),
  currency: z.string().regex(/^[A-Z]{3}$/),
});
export const trialDays = z.number().int().min(1).max(365);
export type Status = "TRIALING" | "ACTIVE" | "PAST_DUE" | "PAUSED" | "CANCELLED" | "EXPIRED" | "SUSPENDED";
export function remainingTrialDays(end: string, now = Date.now()) {
  return Math.max(0, Math.ceil((Date.parse(end) - now) / 86400000));
}
