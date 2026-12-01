"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "23505", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/branches?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : e.message.includes("Subscription limit") ? "Your plan's branch limit has been reached. Upgrade your plan to add or reactivate branches." : fallback);
const optional = (max: number) => z.string().trim().max(max).transform(v => v || null);
const details = z.object({ name: z.string().trim().min(2).max(120), address: optional(300), phone: optional(40) });
const read = (form: FormData) => details.safeParse({ name: form.get("name") ?? "", address: form.get("address") ?? "", phone: form.get("phone") ?? "" });

export async function createBranch(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const p = read(form);
  if (!p.success) return go("error", "Enter a branch name of 2-120 characters.");
  const { error } = await client.rpc("create_branch", { p_organization_id: organizationId, p_name: p.data.name, p_address: p.data.address, p_phone: p.data.phone });
  if (error) return fail(error, "Could not create the branch.");
  revalidatePath("/workspace/branches");
  return go("ok", "Branch created.");
}

export async function updateBranch(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const id = z.uuid().safeParse(form.get("branchId"));
  const p = read(form);
  if (!id.success || !p.success) return go("error", "Enter a branch name of 2-120 characters.");
  const { error } = await client.rpc("update_branch", { p_organization_id: organizationId, p_branch_id: id.data, p_name: p.data.name, p_address: p.data.address, p_phone: p.data.phone, p_active: form.get("active") === "true" });
  if (error) return fail(error, "Could not update the branch.");
  revalidatePath("/workspace/branches");
  return go("ok", "Branch updated.");
}

export async function setMemberBranches(form: FormData) {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const p = z.object({ userId: z.uuid(), branchIds: z.array(z.uuid()).min(1).max(100) }).safeParse({ userId: form.get("userId"), branchIds: form.getAll("branchIds") });
  if (!p.success) return go("error", "Choose at least one branch for this team member.");
  const { error } = await client.rpc("set_member_branches", { p_organization_id: organizationId, p_user_id: p.data.userId, p_branch_ids: p.data.branchIds });
  if (error) return fail(error, "Could not update branch access.");
  revalidatePath("/workspace/branches");
  return go("ok", "Branch access updated.");
}
