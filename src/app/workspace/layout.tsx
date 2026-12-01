import { WorkspaceShell } from "@/components/workspace-shell";
import { requireWorkspace } from "@/lib/permissions/workspace";

export const metadata = { title: "Business workspace" };

export default async function WorkspaceLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const { client, user, organizationId, role, roleLabel, permissions } = await requireWorkspace();
  const [{ data: organization, error: organizationError }, { data: branches, error: branchError }] = await Promise.all([
    client.from("organizations").select("name").eq("id", organizationId).single(),
    client.from("branches").select("id").eq("organization_id", organizationId).eq("active", true),
  ]);
  if (organizationError || branchError) throw new Error("Unable to load workspace navigation");
  return <WorkspaceShell organizationName={organization.name} userEmail={user.email ?? ""} role={role} roleLabel={roleLabel} permissions={[...permissions]} branchCount={branches.length}>{children}</WorkspaceShell>;
}
