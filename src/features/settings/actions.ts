"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
export type SettingsState = { error?: string; message?: string };

export async function createBranch(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const parsed = z.string().trim().min(2).max(120).safeParse(form.get("name"));
  if (!parsed.success) return { error: "Branch name must have 2-120 characters." };
  const { error } = await client.rpc("create_branch", { p_organization_id: organizationId, p_name: parsed.data });
  if (error) return { error: error.code === "23505" ? "That branch name already exists." : "Could not create branch." };
  revalidatePath("/workspace/settings");
  revalidatePath("/workspace");
  return { message: "Branch added." };
}

export async function setBranchActive(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const parsed = z.object({ branchId: z.uuid(), active: z.enum(["true", "false"]), confirmed: z.literal("on") })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Confirm the branch status change." };
  const { error } = await client.rpc("set_branch_active", {
    p_organization_id: organizationId, p_branch_id: parsed.data.branchId, p_active: parsed.data.active === "true",
  });
  if (error) return { error: "Branch state could not be updated." };
  revalidatePath("/workspace/settings");
  revalidatePath("/workspace");
  return { message: "Branch status updated." };
}
