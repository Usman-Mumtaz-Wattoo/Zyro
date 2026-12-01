"use server";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/features/platform/access";
import { features, planSchema, trialDays } from "./model";

export async function savePlan(form: FormData) {
  const { client } = await requireOwner();
  const price = (key: string) => {
    const raw = form.get(key);
    return raw === null || raw === "" ? null : Number(raw);
  };
  const value = planSchema.parse({ name: form.get("name"), description: form.get("description"), planType: form.get("planType") ?? "PAID", monthly: price("monthly"), yearly: price("yearly"), currency: form.get("currency") });
  const settings = Object.fromEntries(features.map(feature => {
    const raw = String(form.get(feature + "Limit") ?? "");
    const limit = raw === "" ? null : Number(raw);
    if (limit !== null && (!Number.isInteger(limit) || limit < 0 || limit > 2147483647)) throw new Error("Invalid feature limit");
    return [feature, { enabled: form.get(feature) === "on", limit }];
  }));
  const { error } = await client.rpc("save_subscription_plan", { p_id: form.get("id") || null, p_name: value.name, p_description: value.description, p_monthly: value.monthly, p_yearly: value.yearly, p_currency: value.currency, p_active: form.get("active") === "on", p_order: Number(form.get("order")), p_features: settings, p_type: value.planType });
  if (error) throw new Error("Unable to save plan. Check the configuration and database availability.");
  revalidatePath("/platform-admin");
}
export async function configureTrial(form: FormData) {
  const { client } = await requireOwner();
  const days = trialDays.parse(Number(form.get("days")));
  const { error } = await client.rpc("configure_trial", { p_days: days, p_plan: form.get("plan") || null, p_enabled: form.get("enabled") === "on" });
  if (error) throw new Error("Unable to configure trial. Select an active plan.");
  revalidatePath("/platform-admin");
}
export async function changeSubscription(form: FormData) {
  const { client } = await requireOwner();
  const { error } = await client.rpc("transition_subscription", { p_org: form.get("organization"), p_status: form.get("status") });
  if (error) throw new Error("Subscription transition was rejected.");
  revalidatePath("/platform-admin");
}

export async function enrollOrganization(form: FormData) {
  const { client } = await requireOwner();
  const { error } = await client.rpc("enroll_organization_trial", { p_org: form.get("organization") });
  if (error) throw new Error("Unable to enroll business. Check the business ID and trial configuration.");
  revalidatePath("/platform-admin");
}

