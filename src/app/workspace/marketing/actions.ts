"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseMoney } from "@/lib/money/calculate";

const dateField = z.union([z.literal(""), z.iso.date()]);
const schema = z.object({
  id: z.union([z.literal(""), z.uuid()]), code: z.string().trim().min(3).max(30), description: z.string().trim().max(120),
  kind: z.enum(["percent", "fixed"]), value: z.string().trim().min(1).max(12), minSubtotal: z.string().trim().max(12), maxDiscount: z.string().trim().max(12),
  startsOn: dateField, endsOn: dateField, maxRedemptions: z.string().trim().max(7), active: z.enum(["true", "false"]),
});
const back = (message: string, ok = false): never => redirect(`/workspace/marketing?${ok ? "saved" : "error"}=${encodeURIComponent(message)}`);

export async function saveCoupon(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const parsed = schema.safeParse(Object.fromEntries(["id", "code", "description", "kind", "value", "minSubtotal", "maxDiscount", "startsOn", "endsOn", "maxRedemptions", "active"].map(k => [k, String(form.get(k) ?? "")])));
  if (!parsed.success) return back("Check the coupon details and try again.");
  const d = parsed.data;
  let valueMinor: bigint, minMinor = 0n, maxMinor: bigint | null = null;
  try {
    if (d.kind === "percent") { const pct = Number(d.value); if (!(pct > 0 && pct <= 100) || Math.round(pct * 100) !== pct * 100) throw new Error(); valueMinor = BigInt(Math.round(pct * 100)); }
    else valueMinor = parseMoney(d.value);
    if (d.minSubtotal) minMinor = parseMoney(d.minSubtotal);
    if (d.maxDiscount) maxMinor = parseMoney(d.maxDiscount);
  } catch { return back("Enter valid amounts: percentages up to 100 with two decimals at most, and PKR amounts with at most two decimals."); }
  const redemptions = d.maxRedemptions ? Number(d.maxRedemptions) : null;
  if (redemptions !== null && (!Number.isInteger(redemptions) || redemptions < 1)) return back("Redemption limit must be a whole number above zero.");
  const { error } = await client.rpc("save_coupon", {
    p_organization_id: organizationId, p_id: d.id || null, p_code: d.code, p_description: d.description, p_kind: d.kind, p_value: valueMinor.toString(),
    p_min_subtotal_minor: minMinor.toString(), p_max_discount_minor: maxMinor === null ? null : maxMinor.toString(), p_starts_on: d.startsOn || null, p_ends_on: d.endsOn || null,
    p_max_redemptions: redemptions, p_active: d.active === "true",
  });
  if (error) return back(error.code === "22023" || error.code === "23505" ? error.message : error.code === "42501" ? "You do not have permission to manage coupons." : "The coupon could not be saved.");
  revalidatePath("/workspace/marketing");
  return back("Coupon saved.", true);
}
