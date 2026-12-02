"use server";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";

const schema = z.object({ productId: z.uuid(), label: z.string().trim().max(60), otherId: z.union([z.uuid(), z.literal("")]), otherLabel: z.string().trim().max(60), remove: z.string() });
const done = (id: string, key: "saved" | "error", message: string): never => redirect(`/workspace/catalog/${id}?${key}=${encodeURIComponent(message)}`);

/** Variants are ordinary sibling products (own SKU, price and stock) that share a group id and carry a label such as Size or Colour. */
export async function saveVariant(form: FormData) {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const p = schema.safeParse(Object.fromEntries(["productId", "label", "otherId", "otherLabel", "remove"].map(k => [k, String(form.get(k) ?? "")])));
  if (!p.success) return redirect("/workspace/catalog");
  const d = p.data;
  const set = (product: string, group: string | null, label: string) => client.rpc("set_product_variant", { p_organization_id: organizationId, p_product_id: product, p_group_id: group, p_label: label });
  if (d.remove === "1") {
    const { error } = await set(d.productId, null, "");
    if (error) return done(d.productId, "error", "The variant could not be removed.");
    revalidatePath("/workspace/pos"); return done(d.productId, "saved", "Removed from its variant group.");
  }
  if (!d.label) return done(d.productId, "error", "Enter a label for this variant, such as Size M or Red.");
  const own = await client.from("products").select("variant_group_id").eq("organization_id", organizationId).eq("id", d.productId).maybeSingle();
  if (own.error || !own.data) return done(d.productId, "error", "Product not found.");
  let group = own.data.variant_group_id as string | null;
  if (d.otherId) {
    if (d.otherId === d.productId) return done(d.productId, "error", "Choose a different product to group with.");
    const other = await client.from("products").select("variant_group_id,variant_label").eq("organization_id", organizationId).eq("id", d.otherId).maybeSingle();
    if (other.error || !other.data) return done(d.productId, "error", "The other product was not found.");
    group = (other.data.variant_group_id as string | null) ?? group ?? randomUUID();
    if (!other.data.variant_group_id) {
      if (!d.otherLabel) return done(d.productId, "error", "Enter a label for the other product as well.");
      const r = await set(d.otherId, group, d.otherLabel);
      if (r.error) return done(d.productId, "error", r.error.code === "22023" ? r.error.message : "The other product could not be updated.");
    }
  }
  if (!group) return done(d.productId, "error", "Choose a product to group this one with.");
  const { error } = await set(d.productId, group, d.label);
  if (error) return done(d.productId, "error", error.code === "22023" ? error.message : "The variant could not be saved.");
  revalidatePath("/workspace/pos"); revalidatePath("/workspace/catalog");
  return done(d.productId, "saved", "Variant saved.");
}
