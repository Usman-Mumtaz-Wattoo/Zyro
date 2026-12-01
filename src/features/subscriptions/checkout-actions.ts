"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { cookies } from "next/headers";

export async function requestCheckout(form: FormData) {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") throw new Error("Only business owners can request subscription invoices.");
  const data = z.object({ plan: z.uuid(), interval: z.enum(["MONTHLY","YEARLY"]) }).safeParse(Object.fromEntries(form));
  if (!data.success) throw new Error("Select a valid plan and billing period.");
  const { error } = await client.rpc("request_subscription_checkout", {
    p_org: organizationId, p_plan: data.data.plan, p_interval: data.data.interval,
  });
  if (error) {
    console.error(`Subscription checkout request failed: code=${error.code ?? "unknown"}`);
    throw new Error("The invoice could not be requested. Check the plan and any existing open invoice.");
  }
  (await cookies()).delete("zyro_pricing_intent");
  revalidatePath("/workspace/settings/subscription");
  redirect("/workspace/settings/subscription");
}

export async function cancelSubscription(form: FormData) {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") throw new Error("Only business owners can cancel subscriptions.");
  if (form.get("confirm") !== "on") throw new Error("Confirm immediate cancellation before continuing.");
  const { error } = await client.rpc("tenant_cancel_subscription", { p_org: organizationId });
  if (error) {
    console.error(`Subscription cancellation failed: code=${error.code ?? "unknown"}`);
    throw new Error("Cancellation could not be completed. Check your subscription status.");
  }
  revalidatePath("/workspace/settings/subscription");
  redirect("/workspace/settings/subscription");
}
