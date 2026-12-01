"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseMoney } from "@/lib/money/calculate";
import { parseStockAdjustment } from "@/features/inventory/rules";

export type FormState = { error?: string; message?: string; savedId?: string };
export async function lookupCategories(value: string) {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const parsed = z.string().trim().min(1).max(80).safeParse(value);
  if (!parsed.success) return [];
  const escaped = parsed.data.replace(/[\\%_]/g, "\\$&");
  const { data, error } = await client.from("categories").select("id,name")
    .eq("organization_id", organizationId).ilike("name", `%${escaped}%`)
    .order("name").limit(100);
  if (error) throw new Error("Unable to search categories");
  return data ?? [];
}
const optionalId = z.union([z.uuid(), z.literal("")]);
const productSchema = z.object({
  productId: optionalId, name: z.string().trim().min(1).max(160), sku: z.string().trim().min(1).max(80),
  barcode: z.string().trim().max(80), categoryId: optionalId, taxClassification: z.enum(["goods", "service", "exempt"]),
  price: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/), cost: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/)
});

function mutationError(code?: string): FormState {
  if (code === "23505") return { error: "That SKU, barcode, or category name already exists in your business." };
  if (code === "42501") return { error: "You do not have permission to make this change." };
  if (code === "22023") return { error: "The request is no longer valid. Check the stock amount and whether the product and branch are active." };
  return { error: "The change could not be saved. Check your entries and try again." };
}

export async function saveProduct(_state: FormState, form: FormData): Promise<FormState> {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const parsed = productSchema.safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Check the name, SKU, category and prices. Prices need at most two decimal places." };
  const item = parsed.data;
  const opening = z.object({ quantity: z.string().regex(/^\d{1,10}$/), branch: z.union([z.uuid(), z.literal("")]), reason: z.string().trim().min(3).max(240) }).safeParse({ quantity: form.get("openingQuantity") ?? "0", branch: form.get("openingBranch") ?? "", reason: form.get("stockReason") ?? "Opening stock" });
  if (!opening.success || BigInt(opening.data.quantity)>1000000000n) return { error: "Enter a valid opening stock quantity and reason." };
  const { data, error } = await client.rpc(item.productId ? "save_product" : "create_product_with_stock", {
    p_organization_id: organizationId, ...(item.productId ? { p_product_id: item.productId } : { p_branch_id: opening.data.branch || null, p_opening_quantity: opening.data.quantity, p_stock_reason: opening.data.reason }), p_name: item.name,
    p_sku: item.sku, p_barcode: item.barcode, p_category_id: item.categoryId || null, p_tax_classification: item.taxClassification,
    p_price_minor: parseMoney(item.price).toString(), p_cost_minor: parseMoney(item.cost).toString()
  });
  if (error) return mutationError(error.code);
  revalidatePath("/workspace/catalog");
  if (item.productId) revalidatePath(`/workspace/catalog/${item.productId}`);
  return { message: "Product saved.", savedId: String(data) };
}

export async function createCategory(_state: FormState, form: FormData): Promise<FormState> {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const parsed = z.string().trim().min(1).max(80).safeParse(form.get("name"));
  if (!parsed.success) return { error: "Enter a category name of 1–80 characters." };
  const { error } = await client.rpc("create_category", { p_organization_id: organizationId, p_name: parsed.data });
  if (error) return mutationError(error.code);
  revalidatePath("/workspace/catalog", "layout");
  revalidatePath("/workspace/catalog/categories");
  return { message: "Category created. It is now available in the product form." };
}

export async function renameCategory(_state: FormState, form: FormData): Promise<FormState> {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const parsed = z.object({ categoryId: z.uuid(), name: z.string().trim().min(1).max(80) })
    .safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Enter a category name of 1-80 characters." };
  const { error } = await client.rpc("rename_category", {
    p_organization_id: organizationId, p_category_id: parsed.data.categoryId, p_name: parsed.data.name,
  });
  if (error?.code === "22023") return { error: "Category no longer exists or its name is invalid. Refresh and try again." };
  if (error?.code === "23505") return { error: "A category with that name already exists in your business." };
  if (error) return mutationError(error.code);
  revalidatePath("/workspace/catalog", "layout");
  revalidatePath("/workspace/catalog/categories");
  revalidatePath(`/workspace/catalog/categories/${parsed.data.categoryId}`);
  return { message: "Category renamed. Products keep their category and history." };
}

export async function setProductActive(_state: FormState, form: FormData): Promise<FormState> {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const parsed = z.object({ productId: z.uuid(), active: z.enum(["true", "false"]), confirmed: z.literal("on") }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Confirm the product status change first." };
  const { error } = await client.rpc("set_product_active", { p_organization_id: organizationId, p_product_id: parsed.data.productId, p_active: parsed.data.active === "true" });
  if (error) return mutationError(error.code);
  revalidatePath("/workspace/catalog");
  revalidatePath(`/workspace/catalog/${parsed.data.productId}`);
  return { message: parsed.data.active === "true" ? "Product restored." : "Product archived. Its history is preserved." };
}

export async function adjustStock(_state: FormState, form: FormData): Promise<FormState> {
  const { client, organizationId, role } = await requireWorkspace("inventory.write");
  if (role !== "OWNER" && role !== "MANAGER") return { error: "Only owners and managers can adjust stock." };
  const parsed = z.object({ productId: z.uuid(), branchId: z.uuid(), requestKey: z.uuid(), delta: z.string(), reason: z.string().trim().min(3).max(240) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: "Select a branch and enter a reason of 3–240 characters." };
  let delta: bigint;
  try { delta = parseStockAdjustment(parsed.data.delta); }
  catch { return { error: "Enter a non-zero whole quantity, from -1,000,000,000 to 1,000,000,000." }; }
  const { error, data } = await client.rpc("adjust_stock", {
    p_organization_id: organizationId, p_branch_id: parsed.data.branchId, p_product_id: parsed.data.productId,
    p_delta: delta.toString(), p_reason: parsed.data.reason, p_request_key: parsed.data.requestKey
  });
  if (error) return mutationError(error.code);
  revalidatePath(`/workspace/catalog/${parsed.data.productId}`);
  return { message: "Stock adjustment recorded.", savedId: String(data) };
}

