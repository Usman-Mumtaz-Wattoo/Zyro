"use server";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";

export type InventoryProduct = {
  id: string;
  name: string;
  sku: string;
  barcode: string | null;
  cost_price_minor: number | null;
};

export async function lookupInventoryProducts(value: string): Promise<InventoryProduct[]> {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const parsed = z.string().trim().min(1).max(80).safeParse(value);
  if (!parsed.success) return [];
  const escaped = parsed.data.replace(/[\\%_]/g, "\\$&");
  const base = () => client.from("products").select("id,name,sku,barcode")
    .eq("organization_id", organizationId).eq("active", true);
  const [sku, barcode, name] = await Promise.all([
    base().ilike("sku", escaped).limit(1),
    base().ilike("barcode", escaped).limit(1),
    base().ilike("name", `%${escaped}%`).order("name").limit(100),
  ]);
  if (sku.error || barcode.error || name.error) throw new Error("Unable to search the product catalog");
  const found = [...(sku.data ?? []), ...(barcode.data ?? []), ...(name.data ?? [])];
  const unique = found.filter((product, index) => found.findIndex(other => other.id === product.id) === index);
  if (!unique.length) return [];
  const { data: costs, error } = await client.from("product_costs").select("product_id,cost_price_minor")
    .eq("organization_id", organizationId).in("product_id", unique.map(product => product.id));
  if (error) throw new Error("Unable to load product costs");
  return unique.map(product => ({
    ...product,
    cost_price_minor: costs?.find(cost => cost.product_id === product.id)?.cost_price_minor ?? null,
  }));
}
