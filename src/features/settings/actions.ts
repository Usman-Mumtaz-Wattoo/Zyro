"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
export type SettingsState = { error?: string; message?: string };

export async function saveReceiptSettings(_state: SettingsState, form: FormData): Promise<SettingsState> {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const fields = z.object({
    logo_url: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(512)]),
    receipt_header: z.string().trim().max(240), receipt_footer: z.string().trim().max(240),
    ntn: z.string().trim().regex(/^[\d-]{0,24}$/), strn: z.string().trim().regex(/^[\d-]{0,24}$/),
  }).safeParse(Object.fromEntries(form));
  if (!fields.success) return { error: "Use an HTTPS logo URL and check the receipt and tax details." };
  const { error } = await client.from("store_receipt_settings").upsert({ ...fields.data, logo_url: fields.data.logo_url || null, organization_id: organizationId });
  if (error) return { error: "Unable to save receipt settings. Try again." };
  revalidatePath("/workspace/settings");
  revalidatePath("/workspace/sales/[id]", "page");
  return { message: "Receipt settings saved." };
}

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
