import { WorkspaceShell } from "@/components/workspace-shell";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { SubscriptionBanner } from "@/features/subscriptions/subscription-banner";

export const metadata = { title: "Business workspace" };

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { user, organizationName, role, roleLabel, permissions, branches, subscription, gate } = await requireWorkspace();
  return <WorkspaceShell organizationName={organizationName} userEmail={user.email ?? ""} role={role} roleLabel={roleLabel}
    permissions={[...permissions]} branchCount={branches.length} gate={gate}>
    {role === "OWNER" && <SubscriptionBanner subscription={subscription} />}
    {children}
  </WorkspaceShell>;
}
