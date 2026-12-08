import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/features/auth/require-user";
import { can as canWith, type Permission } from "./index";

const readWorkspace = cache(async () => {
  const { client, user } = await requireUser();
  // The initial MVP selects the earliest active membership deterministically.
  // Browser-supplied organization identifiers never establish authority.
  const { data, error } = await client.from("organization_memberships")
    .select("organization_id,role").eq("user_id", user.id).eq("active", true)
    .order("created_at").order("organization_id").limit(1);
  if (error) throw new Error("Unable to verify business access");
  if (!data?.length) redirect("/onboarding");
  const membership = data[0];
  // Effective permissions (built-in role, template or custom role) are resolved by the database.
  const access = await client.rpc("my_access", { p_organization_id: membership.organization_id });
  if (access.error || !access.data) throw new Error("Unable to verify business access");
  const permissions: ReadonlySet<string> = new Set<string>(Array.isArray(access.data.permissions) ? access.data.permissions : []);
  return {
    client, user,
    organizationId: membership.organization_id as string,
    role: membership.role as string,
    roleLabel: String(access.data.role_label ?? membership.role),
    permissions,
    can: (required: Permission | readonly Permission[]) => canWith(permissions, required),
  };
});

export async function requireWorkspace(permission?: Permission) {
  const workspace = await readWorkspace();
  if (permission && !workspace.permissions.has(permission)) redirect("/workspace?access=denied");
  return workspace;
}
