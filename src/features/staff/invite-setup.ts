import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { createClient } from "@/lib/supabase/server";

export const staffInviteToken = z.string().regex(/^[0-9a-f]{64}$/);
export const staffRoles = {
  MANAGER: "Manager",
  CASHIER: "Cashier",
  INVENTORY_MANAGER: "Inventory manager",
  ACCOUNTANT: "Accountant",
} as const;

const preview = z.object({
  email: z.email(),
  role: z.enum(["MANAGER", "CASHIER", "INVENTORY_MANAGER", "ACCOUNTANT"]),
  existing_account: z.boolean(),
  needs_password: z.boolean(),
});

export function hashStaffInvite(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function staffInviteDetails(client: Awaited<ReturnType<typeof createClient>>, token: string) {
  const { data, error } = await client.rpc("staff_invitation_preview", { p_token_hash: hashStaffInvite(token) });
  if (error) throw new Error("Could not check the team invitation");
  return preview.safeParse(data).data ?? null;
}
