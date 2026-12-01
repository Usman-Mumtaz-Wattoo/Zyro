"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/customers/loyalty?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : fallback);

export async function saveLoyaltySettings(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const p = z.object({ rate: z.coerce.number().int().min(0).max(1000) }).safeParse({ rate: form.get("rate") });
  if (!p.success) return go("error", "Enter points per PKR 100 between 0 and 1000.");
  const { error } = await client.rpc("save_loyalty_settings", { p_organization_id: organizationId, p_enabled: form.get("enabled") === "on", p_points_per_hundred_pkr: p.data.rate });
  if (error) return fail(error, "Could not save loyalty settings.");
  revalidatePath("/workspace/customers/loyalty");
  return go("ok", "Loyalty settings saved.");
}

export async function adjustPoints(form: FormData) {
  const { client, organizationId } = await requireWorkspace("sales.refund");
  const p = z.object({ id: z.uuid(), points: z.coerce.number().int().min(-1000000).max(1000000).refine(n => n !== 0), reason: z.string().trim().min(3).max(200) })
    .safeParse({ id: form.get("customerId"), points: form.get("points"), reason: form.get("reason") });
  if (!p.success) return go("error", "Enter a non-zero number of points and a reason of 3-200 characters.");
  const { error } = await client.rpc("adjust_loyalty_points", { p_organization_id: organizationId, p_customer_id: p.data.id, p_points: p.data.points, p_reason: p.data.reason });
  if (error) return fail(error, "Could not adjust points.");
  revalidatePath("/workspace/customers/loyalty");
  return go("ok", "Points adjusted.");
}
