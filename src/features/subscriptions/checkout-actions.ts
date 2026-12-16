"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { cookies } from "next/headers";
import { checkoutUrl, createPassport, createTracker, reconcile, safepayConfig, safepayStatus } from "@/features/console/safepay";
import { trialSession } from "./trial-card";

export type CheckoutState = { error?: string };
const input = z.object({ plan: z.uuid(), interval: z.enum(["MONTHLY", "YEARLY"]) });

function invoiceMessage(message?: string) {
  if (message?.includes("different plan")) return "You already have an open invoice for another plan or billing period. Pay it first, or contact ZYRO to change it.";
  if (message?.includes("Contact ZYRO")) return "Your subscription is active. Contact ZYRO to change your plan or billing period.";
  return "We couldn't start checkout for this plan. Please try again or contact ZYRO.";
}

/**
 * Creates (or reuses) the owner's open invoice, opens a Safepay sandbox payment session for the amount
 * stored on that invoice and sends the owner to Safepay's hosted checkout. The browser supplies only a
 * plan id and interval; the organization comes from the session and the price from the database.
 * Nothing is activated here: only the verified webhook/return reconciliation can do that.
 */
export async function startCheckout(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") return { error: "Only the business owner can subscribe." };
  const data = input.safeParse(Object.fromEntries(form));
  if (!data.success) return { error: "Select a valid plan and billing period." };
  const status = safepayStatus(), config = safepayConfig();
  if (status.liveRequested || !config || !status.siteUrl) return { error: "Online payment is not available yet. Please contact ZYRO to subscribe." };
  const created = await client.rpc("request_subscription_checkout", { p_org: organizationId, p_plan: data.data.plan, p_interval: data.data.interval });
  if (created.error) { console.error(`Subscription checkout request failed: code=${created.error.code ?? "unknown"}`); return { error: invoiceMessage(created.error.message) }; }
  return openSafepay(client, organizationId, String(created.data), status.siteUrl, config);
}

type Client = Awaited<ReturnType<typeof requireWorkspace>>["client"];
/** Opens Safepay hosted checkout for an open invoice of this business. Redirects on success. */
async function openSafepay(client: Client, organizationId: string, invoiceId: string, siteUrl: string, config: NonNullable<ReturnType<typeof safepayConfig>>): Promise<CheckoutState> {
  const open = await client.rpc("tenant_checkout_invoice", { p_org: organizationId, p_invoice: invoiceId });
  const invoice = open.data as { number?: string; currency?: string; outstanding_minor?: string } | null;
  if (open.error || !invoice?.number || !invoice.currency || !invoice.outstanding_minor) return { error: "This invoice is not open for payment." };
  let target: string;
  try {
    // Use the previously verified shopper for a user-initiated subscription payment.
    let customer: string | undefined;
    try { const saved = await trialSession(await requireWorkspace()); if (saved?.verified_at) customer = saved.customer_token; } catch { /* Existing paid checkout works without a saved card. */ }
    const tracker = await createTracker(config, BigInt(invoice.outstanding_minor), invoice.currency, invoice.number, "zyro-subscription", customer);
    const started = await client.rpc("tenant_start_gateway_payment", { p_org: organizationId, p_invoice: invoiceId, p_tracker: tracker });
    if (started.error) { console.error(`Gateway payment record failed: code=${started.error.code ?? "unknown"}`); return { error: "We couldn't record your payment session. Please try again." }; }
    const tbt = await createPassport(config);
    const back = `${siteUrl}/api/billing/safepay/return?invoice=${invoiceId}&ctx=tenant`;
    target = checkoutUrl({ tracker, tbt, customer, redirectUrl: back, cancelUrl: `${back}&cancelled=1` });
  } catch (error) {
    console.error(`Safepay session failed: ${(error as Error).message}`);
    return { error: "Safepay could not be reached. Nothing was charged. Please try again in a moment." };
  }
  (await cookies()).delete("zyro_pricing_intent");
  redirect(target);
}

function changeMessage(message?: string) {
  if (message?.includes("Reduce it first")) return message.replace(/^.*?(Your business has)/, "$1");
  if (message?.includes("already your current plan")) return "This is already your current plan.";
  if (message?.includes("being confirmed")) return "A payment for an earlier upgrade is still being confirmed. Check your payment status first.";
  if (message?.includes("Contact ZYRO")) return "Your subscription is set to end. Contact ZYRO to change it.";
  return "We couldn't change your plan. Please try again or contact ZYRO.";
}

/** Upgrade (pay the prorated difference now) or schedule a downgrade / billing-period switch for renewal. */
export async function changePlan(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") return { error: "Only the business owner can change the plan." };
  const data = input.safeParse(Object.fromEntries(form));
  if (!data.success) return { error: "Select a valid plan and billing period." };
  const changed = await client.rpc("tenant_change_plan", { p_org: organizationId, p_plan: data.data.plan, p_interval: data.data.interval });
  if (changed.error) { console.error(`Plan change failed: code=${changed.error.code ?? "unknown"}`); return { error: changeMessage(changed.error.message) }; }
  const result = changed.data as { result?: string; invoice_id?: string } | null;
  if (result?.result === "pay_now" && result.invoice_id) {
    const status = safepayStatus(), config = safepayConfig();
    if (status.liveRequested || !config || !status.siteUrl) return { error: "Online payment is not available yet. Please contact ZYRO to upgrade." };
    return openSafepay(client, organizationId, result.invoice_id, status.siteUrl, config);
  }
  revalidatePath("/workspace", "layout");
  redirect("/workspace/billing?notice=scheduled");
}

export async function cancelScheduledChange() {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") redirect("/workspace");
  const { error } = await client.rpc("tenant_cancel_scheduled_change", { p_org: organizationId });
  if (error) redirect("/workspace/billing?notice=cancel-change-failed");
  revalidatePath("/workspace", "layout");
  redirect("/workspace/billing?notice=change-cancelled");
}

export async function startTrial() {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") redirect("/workspace");
  const { data, error } = await client.rpc("tenant_trial_eligibility", { p_org: organizationId });
  if (error || !data?.eligible) redirect("/workspace/billing?notice=trial-unavailable");
  redirect("/trial-card");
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
  revalidatePath("/workspace", "layout");
  redirect("/workspace/billing");
}

/** Re-checks the owner's unsettled Safepay payments with Safepay itself (never trusts the browser). */
export async function refreshPayments() {
  const { client, organizationId, role } = await requireWorkspace();
  if (role !== "OWNER") redirect("/workspace");
  const history = await client.rpc("tenant_payment_history", { p_org: organizationId });
  if (history.error) redirect("/workspace/billing?notice=refresh-failed");
  const rows = (Array.isArray(history.data) ? history.data : []) as { reference: string | null; status: string }[];
  const pending = rows.filter(r => r.reference && ["PENDING", "PROCESSING"].includes(r.status)).slice(0, 5);
  let failed = false;
  for (const row of pending) {
    try {
      const result = await reconcile(row.reference!, "manual_check");
      if (result.error) failed = true;
    } catch {
      failed = true;
    }
  }
  revalidatePath("/workspace", "layout");
  const notice = failed ? "refresh-failed" : pending.length ? "refreshed" : "nothing-to-refresh";
  redirect(`/workspace/billing?notice=${notice}`);
}
