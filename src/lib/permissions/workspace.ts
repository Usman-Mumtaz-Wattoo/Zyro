import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { requireUser } from "@/features/auth/require-user";
import type { BranchOption } from "@/lib/branch-select";
import type { BannerRow } from "@/features/subscriptions/billing-model";
import { can as canWith, type Permission } from "./index";

type Bootstrap = {
  organization_id: string;
  role: string;
  organization_name: string;
  access: { role_label?: string; permissions?: string[] };
  branches: BranchOption[];
  subscription: BannerRow;
  gate: "open" | "no_plan" | "inactive";
};

const readWorkspace = cache(async () => {
  const { client, user } = await requireUser();
  const { data, error } = await client.rpc("get_workspace_bootstrap");
  if (error) throw new Error("Unable to verify business access");
  if (!data) redirect("/onboarding");

  const bootstrap = data as Bootstrap;
  const permissions: ReadonlySet<string> = new Set(bootstrap.access.permissions ?? []);
  return {
    client, user,
    organizationId: bootstrap.organization_id,
    organizationName: bootstrap.organization_name,
    role: bootstrap.role,
    roleLabel: bootstrap.access.role_label ?? bootstrap.role,
    branches: bootstrap.branches,
    subscription: bootstrap.subscription,
    gate: bootstrap.gate,
    permissions,
    can: (required: Permission | readonly Permission[]) => canWith(permissions, required),
  };
});

export async function requireWorkspace(permission?: Permission) {
  const workspace = await readWorkspace();
  if (permission && !workspace.permissions.has(permission)) redirect("/workspace?access=denied");
  return workspace;
}
