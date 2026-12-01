import "server-only";
import { redirect } from "next/navigation";
import { requireUser } from "@/features/auth/require-user";
import { hasPermission, type Permission } from "./index";

export async function requireWorkspace(permission?: Permission) {
  const { client, user } = await requireUser();
  // The initial MVP selects the earliest active membership deterministically.
  // Browser-supplied organization identifiers never establish authority.
  const { data, error } = await client.from("organization_memberships")
    .select("organization_id,role").eq("user_id", user.id).eq("active", true)
    .order("created_at").order("organization_id").limit(1);
  if (error) throw new Error("Unable to verify business access");
  if (!data?.length) redirect("/onboarding");
  const membership = data[0];
  if (permission && !hasPermission(membership.role, permission)) redirect("/workspace?access=denied");
  return { client, user, organizationId: membership.organization_id as string, role: membership.role as string };
}
