"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

export type RoleState = { error?: string; message?: string };

// RPC errors raised by our own functions use these codes and carry safe, user-facing text.
const SAFE_CODES = new Set(["22023", "23505", "42501"]);
function failure(error: { code?: string; message: string }, fallback: string): RoleState {
  return { error: error.code && SAFE_CODES.has(error.code) ? error.message : fallback };
}
const refresh = () => revalidatePath("/workspace/staff");

const roleSchema = z.object({
  roleId: z.uuid().optional(),
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(240),
  permissions: z.array(z.string().regex(/^[a-z]+(\.[a-z_]+)+$/)).max(60),
});

export async function saveRole(_state: RoleState, form: FormData): Promise<RoleState> {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const parsed = roleSchema.safeParse({
    roleId: form.get("roleId") || undefined,
    name: form.get("name"), description: form.get("description") ?? "", permissions: form.getAll("permissions"),
  });
  if (!parsed.success) return { error: "Enter a role name of 2-60 characters and choose valid permissions." };
  const { error } = await client.rpc("save_custom_role", {
    p_organization_id: organizationId, p_role_id: parsed.data.roleId ?? null,
    p_name: parsed.data.name, p_description: parsed.data.description, p_permissions: parsed.data.permissions,
  });
  if (error) return failure(error, "Could not save the role. Try again.");
  refresh();
  return { message: parsed.data.roleId ? "Role updated." : "Role created." };
}

export async function setRoleActive(_state: RoleState, form: FormData): Promise<RoleState> {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const parsed = z.object({ roleId: z.uuid(), active: z.enum(["true", "false"]) }).safeParse({ roleId: form.get("roleId"), active: form.get("active") });
  if (!parsed.success) return { error: "Invalid role." };
  const { error } = await client.rpc("set_custom_role_active", { p_organization_id: organizationId, p_role_id: parsed.data.roleId, p_active: parsed.data.active === "true" });
  if (error) return failure(error, "Could not update the role.");
  refresh();
  return { message: parsed.data.active === "true" ? "Role activated." : "Role deactivated." };
}

// The role selector posts "builtin:KEY" or "custom:<uuid>".
export async function changeMemberRole(_state: RoleState, form: FormData): Promise<RoleState> {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const parsed = z.object({ userId: z.uuid(), choice: z.string().max(80) }).safeParse({ userId: form.get("userId"), choice: form.get("choice") });
  if (!parsed.success) return { error: "Choose a role." };
  const [kind, value] = parsed.data.choice.split(":");
  const builtin = kind === "builtin" && /^[A-Z_]+$/.test(value ?? "") ? value : null;
  const custom = kind === "custom" && z.uuid().safeParse(value).success ? value : null;
  if (!builtin && !custom) return { error: "Choose a role." };
  const { error } = await client.rpc("set_member_role", { p_organization_id: organizationId, p_user_id: parsed.data.userId, p_role_key: builtin, p_custom_role_id: custom });
  if (error) return failure(error, "Could not change the role.");
  refresh();
  return { message: "Role updated." };
}

export async function setMemberActive(_state: RoleState, form: FormData): Promise<RoleState> {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const parsed = z.object({ userId: z.uuid(), active: z.enum(["true", "false"]) }).safeParse({ userId: form.get("userId"), active: form.get("active") });
  if (!parsed.success) return { error: "Invalid team member." };
  const { error } = await client.rpc("set_member_active", { p_organization_id: organizationId, p_user_id: parsed.data.userId, p_active: parsed.data.active === "true" });
  if (error) return failure(error, "Could not update access.");
  refresh();
  return { message: parsed.data.active === "true" ? "Access restored." : "Access removed." };
}
