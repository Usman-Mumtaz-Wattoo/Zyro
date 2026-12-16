import "server-only";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { safepayConfig, verifyTrialInstrument } from "@/features/console/safepay";

type Workspace = Awaited<ReturnType<typeof requireWorkspace>>;
export type TrialSession = { customer_token: string; tracker: string | null; verified_at: string | null };

export async function trialSession(workspace: Workspace, operation = "get", fields: { p_customer?: string; p_tracker?: string; p_previous_tracker?: string | null; p_payment_method?: string } = {}) {
  const secret = safepayConfig()?.ingestSecret;
  if (!secret || workspace.role !== "OWNER") throw new Error("Trial verification is unavailable");
  const { data, error } = await workspace.client.rpc("tenant_trial_card_session", { p_org: workspace.organizationId, p_secret: secret, p_operation: operation, ...fields });
  if (error) throw new Error("Trial verification could not be recorded");
  return data?.customer_token ? data as TrialSession : null;
}

export async function checkTrialCard(workspace: Workspace, session: TrialSession | null) {
  if (session?.verified_at) return "verified";
  if (!session?.tracker) return "missing";
  const config = safepayConfig();
  if (!config) return "pending";
  const result = await verifyTrialInstrument(config, session.tracker, session.customer_token);
  if (result.status !== "verified") return result.status;
  await trialSession(workspace, "verify", { p_customer: session.customer_token, p_tracker: session.tracker, p_payment_method: result.method });
  return "verified";
}
