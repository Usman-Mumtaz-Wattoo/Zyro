"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseMoney } from "@/lib/money/calculate";

export type PosProduct = { id: string; name: string; sku: string; barcode: string | null; selling_price_minor: number; category_id: string | null; tax_classification: "goods" | "service" | "exempt" };
export type PosCustomer = { id: string; full_name: string; phone: string | null };

export async function lookupPosCustomers(value: string): Promise<PosCustomer[]> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const parsed = z.string().trim().min(1).max(100).safeParse(value);
  if (!parsed.success) return [];
  const escaped = parsed.data.replace(/[\\%_]/g, "\\$&");
  const base = () => client.from("customers").select("id,full_name,phone").eq("organization_id", organizationId);
  const [names, phones] = await Promise.all([
    base().ilike("full_name", `%${escaped}%`).order("full_name").limit(100),
    base().ilike("phone", `%${escaped}%`).order("full_name").limit(100),
  ]);
  if (names.error || phones.error) throw new Error("Unable to search customers");
  const found = [...(names.data ?? []), ...(phones.data ?? [])];
  return found.filter((customer, index) => found.findIndex(other => other.id === customer.id) === index).slice(0, 100);
}

export async function lookupPosProducts(value: string): Promise<PosProduct[]> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const parsed = z.string().trim().min(1).max(80).safeParse(value);
  if (!parsed.success) return [];
  const escaped = parsed.data.replace(/[\\%_]/g, "\\$&");
  const base = () => client.from("products").select("id,name,sku,barcode,selling_price_minor,category_id,tax_classification")
    .eq("organization_id", organizationId).eq("active", true);
  const [sku, barcode, name] = await Promise.all([
    base().ilike("sku", escaped).limit(1),
    base().ilike("barcode", escaped).limit(1),
    base().ilike("name", `%${escaped}%`).order("name").limit(100),
  ]);
  if (sku.error || barcode.error || name.error) throw new Error("Unable to search the product catalog");
  const found = [...(sku.data ?? []), ...(barcode.data ?? []), ...(name.data ?? [])];
  return found.filter((product, index) => found.findIndex(other => other.id === product.id) === index);
}

const checkout = z.object({
  branchId: z.uuid(), idempotencyKey: z.uuid(), customerId: z.union([z.uuid(),z.literal("")]), paymentMethod: z.enum(["cash", "card"]),
  received: z.string().regex(/^\d{1,10}(\.\d{1,2})?$/),
  discountMinor: z.string().regex(/^\d{1,12}$/),
  lines: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(9999) })).min(1).max(100)
});

export type CheckoutState = { error?: string; saleId?: string; invoiceNumber?: string; totalMinor?: string; changeMinor?: string };
export async function completeSale(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  let lines: unknown;
  try { lines = JSON.parse(String(form.get("lines") ?? "")); } catch { return { error: "Your cart is invalid. Please review the items." }; }
  const parsed = checkout.safeParse({
    branchId: form.get("branchId"), idempotencyKey: form.get("idempotencyKey"),
    customerId: form.get("customerId")??"", paymentMethod: form.get("paymentMethod"), received: form.get("received"),
    discountMinor: form.get("discountMinor"), lines
  });
  if (!parsed.success) return { error: "Check the branch, items and payment amount, then try again." };
  const input = parsed.data;
  if (input.paymentMethod === "card" && input.received !== "0" && input.received !== "0.00") return { error: "Card payments must use the exact amount. Do not enter cash received." };
  const { data, error } = await client.rpc("complete_sale_for_customer", {
    p_organization_id: organizationId, p_branch_id: input.branchId, p_idempotency_key: input.idempotencyKey,
    p_customer_id: input.customerId||null, p_payment_method: input.paymentMethod, p_cash_received: parseMoney(input.received).toString(),
    p_discount_minor: input.discountMinor, p_items: input.lines
  });
  if (error) {
    if (error.code === "42501") return { error: "You do not have permission to sell from this branch." };
    if (error.code === "22023") return { error: "Checkout failed. Check stock, prices, discount and payment, then try again." };
    return { error: "The sale was not completed. Your cart is unchanged; please try again." };
  }
  const result = data as { sale_id: string; invoice_number: string; total_minor: number; change_minor: number };
  revalidatePath("/workspace");
  revalidatePath("/workspace/pos");
  redirect("/workspace/sales/" + result.sale_id + "?completed=1");
}


