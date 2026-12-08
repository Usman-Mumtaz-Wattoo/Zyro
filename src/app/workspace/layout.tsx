import { WorkspaceShell } from "@/components/workspace-shell";
import { accessibleBranches } from "@/lib/branch";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { SubscriptionBanner } from "@/features/subscriptions/subscription-banner";

export const metadata = { title: "Business workspace" };

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { client, user, organizationId, role, roleLabel, permissions } = await requireWorkspace();
  const [{ data: organization, error: organizationError }, branches, subscription, gate] = await Promise.all([
    client.from("organizations").select("name,currency").eq("id", organizationId).single(),
    accessibleBranches(client, organizationId),
    role === "OWNER" ? client.from("organization_subscriptions").select("status,billing_interval,trial_end,period_end,subscription_plans!plan_id(name)").eq("organization_id", organizationId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.rpc("subscription_gate", { p_org: organizationId }),
  ]);
  if (organizationError) throw new Error("Unable to load workspace navigation");
  const status = gate.data;
  const workspaceGate = !gate.error && (status === "open" || status === "no_plan" || status === "inactive")
    ? status
    : "unavailable";
  return <WorkspaceShell organizationName={organization.name} userEmail={user.email ?? ""} role={role} roleLabel={roleLabel} permissions={[...permissions]} branchCount={branches.length} gate={workspaceGate}>{role === "OWNER" && !subscription.error && <SubscriptionBanner subscription={subscription.data as never} />}{children}</WorkspaceShell>;
}
