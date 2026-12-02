import { WorkspaceShell } from "@/components/workspace-shell";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { SubscriptionBanner } from "@/features/subscriptions/subscription-banner";

export const metadata = { title: "Business workspace" };

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { client, user, organizationId, role, roleLabel, permissions } = await requireWorkspace();
  const [{ data: organization, error: organizationError }, { data: branches, error: branchError }, subscription, gate] = await Promise.all([
    client.from("organizations").select("name").eq("id", organizationId).single(),
    client.from("branches").select("id").eq("organization_id", organizationId).eq("active", true),
    role === "OWNER" ? client.from("organization_subscriptions").select("status,billing_interval,trial_end,period_end,subscription_plans!plan_id(name)").eq("organization_id", organizationId).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.rpc("subscription_gate", { p_org: organizationId }),
  ]);
  if (organizationError || branchError) throw new Error("Unable to load workspace navigation");
  return <WorkspaceShell organizationName={organization.name} userEmail={user.email ?? ""} role={role} roleLabel={roleLabel} permissions={[...permissions]} branchCount={branches.length} gate={gate.error ? "open" : String(gate.data) as "open" | "no_plan" | "inactive"}>{role === "OWNER" && !subscription.error && <SubscriptionBanner subscription={subscription.data as never} />}{children}</WorkspaceShell>;
}
