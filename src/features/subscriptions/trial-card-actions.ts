"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { checkoutUrl, createPassport, createTrialCustomer, createTrialInstrument, safepayConfig, safepayStatus } from "@/features/console/safepay";
import { checkTrialCard, trialSession } from "./trial-card";

const contactDetails = z.object({ first_name: z.string().trim().min(1).max(100), last_name: z.string().trim().min(1).max(100), phone_number: z.string().trim().regex(/^\+[1-9]\d{7,14}$/) });
export async function startTrialCard(_state: { error?: string }, form: FormData): Promise<{ error?: string }> {
  const workspace = await requireWorkspace();
  const config = safepayConfig(), status = safepayStatus();
  if (workspace.role !== "OWNER" || !config?.ingestSecret || !status.siteUrl || !workspace.user.email) return { error: "Card verification is unavailable. Please try again later." };
  const eligibility = await workspace.client.rpc("tenant_trial_eligibility", { p_org: workspace.organizationId });
  if (eligibility.error || !eligibility.data?.eligible) return { error: "A free trial is not available for this business." };
  if (form.get("consent") !== "on") return { error: "Confirm that Safepay may securely save your card." };
  let target: string;
  try {
    let session = await trialSession(workspace);
    if (!session) {
      const details = contactDetails.safeParse(Object.fromEntries(form));
      if (!details.success) return { error: "Enter your name and phone number, including its country code (e.g. +923001234567)." };
      const customer = await createTrialCustomer(config, { ...details.data, email: workspace.user.email, country: "PK" });
      session = await trialSession(workspace, "customer", { p_customer: customer });
    }
    if (!session) return { error: "Unable to prepare card verification. Please try again." };
    const result = await checkTrialCard(workspace, session);
    if (result === "verified") target = "/workspace/welcome";
    else {
      if (!session.tracker || result === "failed" || form.get("restart") === "yes") {
        const tracker = await createTrialInstrument(config, session.customer_token, workspace.organizationId);
        session = await trialSession(workspace, "tracker", { p_customer: session.customer_token, p_tracker: tracker, p_previous_tracker: session.tracker });
      }
      if (!session?.tracker) return { error: "Unable to open your verification session. Please retry." };
      const tbt = await createPassport(config);
      const back = new URL("/api/billing/safepay/trial-return", status.siteUrl);
      const cancel = new URL("/trial-card?result=cancelled", status.siteUrl);
      target = checkoutUrl({ tracker: session.tracker, customer: session.customer_token, tbt, redirectUrl: back.href, cancelUrl: cancel.href });
    }
  } catch {
    return { error: "Safepay could not complete card verification. Please try again. Your trial has not started." };
  }
  if (target === "/workspace/welcome") revalidatePath("/workspace", "layout");
  redirect(target);
}

export async function checkTrialStatus() {
  const workspace = await requireWorkspace();
  if (workspace.role !== "OWNER") redirect("/workspace");
  let result = "pending";
  try { result = await checkTrialCard(workspace, await trialSession(workspace)); } catch { /* retry is available */ }
  if (result === "verified") {
    revalidatePath("/workspace", "layout");
    redirect("/workspace/welcome");
  }
  redirect(`/trial-card?result=${result}`);
}
