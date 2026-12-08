import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import type { SupabaseClient } from "@supabase/supabase-js";

export const ACTIVE_BRANCH_COOKIE = "zyro_branch";
import { pickBranch, type BranchOption } from "./branch-select";
export { pickBranch, type BranchOption };

/** Active branches the signed-in member may access. Row-level security does the filtering. */
export const accessibleBranches = cache(async (client: SupabaseClient, organizationId: string): Promise<BranchOption[]> => {
  const { data, error } = await client.from("branches").select("id,name")
    .eq("organization_id", organizationId).eq("active", true).order("name");
  if (error) throw new Error("Unable to load branches");
  return data ?? [];
});

/** `active` is null for "all of my branches". */
export async function resolveActiveBranch(client: SupabaseClient, organizationId: string, requested?: string | null) {
  const branches = await accessibleBranches(client, organizationId);
  const store = await cookies();
  return { branches, active: pickBranch(branches, requested ?? store.get(ACTIVE_BRANCH_COOKIE)?.value) };
}
