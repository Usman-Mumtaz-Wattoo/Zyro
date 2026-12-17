"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { alternateBarcode, isNumericCatalogTerm } from "./catalog-search";
import { parseMoney } from "@/lib/money/calculate";

export type PosProduct = { id: string; name: string; sku: string; barcode: string | null; selling_price_minor: number; category_id: string | null; tax_classification: "goods" | "service" | "exempt"; variant_label: string | null; stock: Record<string, number> };
export type PosCustomer = { id: string; full_name: string; phone: string | null };

export async function addPosCustomer(name: string, phone: string): Promise<PosCustomer | null> {
  const details = z.object({ name: z.string().trim().min(2).max(160), phone: z.string().trim().regex(/^(?:\+92|0)3\d{9}$/) }).safeParse({ name, phone });
  if (!details.success) return null;
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const { data, error } = await client.rpc("save_customer", { p_organization_id: organizationId, p_customer_id: null, p_full_name: details.data.name, p_phone: details.data.phone, p_email: null });
  if (error || typeof data !== "string") return null;
  return { id: data, full_name: details.data.name, phone: details.data.phone };
}

export async function lookupPosCustomers(value: string): Promise<PosCustomer[]> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const parsed = z.string().trim().min(1).max(100).safeParse(value);
  if (!parsed.success) return [];
  const { data, error } = await client.rpc("search_workspace_customers", {
    p_org: organizationId, p_search: parsed.data, p_limit: 100, p_offset: 0, p_include_phone: true,
  });
  if (error) throw new Error("Unable to search customers");
  return ((data ?? []) as PosCustomer[]).map(({ id, full_name, phone }) => ({ id, full_name, phone }));
}

export async function lookupPosProducts(value: string, mode: "search" | "scan" = "search"): Promise<PosProduct[]> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const parsed = z.string().trim().min(1).max(80).safeParse(value);
  if (!parsed.success) return [];
  const escaped = parsed.data.replace(/[\\%_]/g, "\\$&");
  const base = () => client.from("products").select("id,name,sku,barcode,selling_price_minor,category_id,tax_classification,variant_label")
    .eq("organization_id", organizationId).eq("active", true);
  const scanning = mode === "scan";
  const codePattern = scanning ? escaped : `%${escaped}%`;
  const numericSearch = !scanning && isNumericCatalogTerm(parsed.data);
  const barcodePattern = numericSearch ? escaped + "%" : codePattern;
  const alternate = alternateBarcode(parsed.data);
  const results = await Promise.all([
    base().ilike("barcode", barcodePattern).order("id").limit(scanning ? 1 : 40),
    base().ilike("sku", codePattern).order("id").limit(scanning ? 1 : 40),
    ...(alternate ? [base().eq("barcode", alternate).limit(1)] : []),
    ...(numericSearch ? [
      base().filter("sku", "match", "(^|[^0-9])" + parsed.data + "([^0-9]|$)").order("id").limit(40),
    ] : []),
    ...(!scanning && !numericSearch ? [
      base().ilike("name", `${escaped}%`).order("name").limit(40),
      base().ilike("name", `%${escaped}%`).order("name").limit(100),
    ] : []),
  ]);
  if (results.some(result => result.error)) throw new Error("Unable to search the product catalog");
  const found = results.flatMap(result => result.data ?? []);
  const unique = found.filter((product, index) => found.findIndex(other => other.id === product.id) === index);
  return withStock(client, organizationId, unique);
}

/** Attach per-branch stock (branches this user can access) to products. Read-only, RLS-scoped. */
export async function withStock<T extends { id: string }>(client: Awaited<ReturnType<typeof requireWorkspace>>["client"], organizationId: string, rows: T[]): Promise<(T & { stock: Record<string, number> })[]> {
  if (!rows.length) return [];
  const { data, error } = await client.from("inventory").select("product_id,branch_id,quantity").eq("organization_id", organizationId).in("product_id", rows.map(r => r.id));
  if (error) throw new Error("Unable to read stock");
  const byProduct = new Map<string, Record<string, number>>();
  for (const row of data ?? []) byProduct.set(row.product_id, { ...(byProduct.get(row.product_id) ?? {}), [row.branch_id]: Number(row.quantity) });
  return rows.map(r => ({ ...r, stock: byProduct.get(r.id) ?? {} }));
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




// ---- Split payments, item discounts, coupons, held carts, offline sync --------------------------------------------
const money = z.string().regex(/^\d{1,12}$/);
const tender = z.union([
  z.object({ method: z.literal("cash"), amountMinor: money, receivedMinor: money }),
  z.object({ method: z.literal("card"), amountMinor: money }),
]);
const salePayload = z.object({
  branchId: z.uuid(), idempotencyKey: z.uuid(), customerId: z.union([z.uuid(), z.literal("")]),
  tenders: z.array(tender).min(1).max(2), discountMinor: money,
  lines: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(9999), discountMinor: money.optional() })).min(1).max(100),
  couponCode: z.string().trim().max(30).optional(), exchangeRefundId: z.union([z.uuid(), z.literal("")]).optional(), heldCartId: z.union([z.uuid(), z.literal("")]).optional(),
  credit: z.boolean().optional(), points: z.number().int().min(0).max(1000000).optional(),
});
export type SalePayload = z.infer<typeof salePayload>;
export type SaleOutcome = { ok: true; saleId: string; invoiceNumber: string; totalMinor: string } | { ok: false; error: string; permanent: boolean };

async function runSale(raw: unknown): Promise<SaleOutcome> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const parsed = salePayload.safeParse(raw);
  if (!parsed.success) return { ok: false, permanent: true, error: "Check the branch, items and payment amounts, then try again." };
  const p = parsed.data;
  const special = p.credit || p.points;
  const { data, error } = special ? await client.rpc("complete_retail_sale", {
    p_org: organizationId, p_branch: p.branchId, p_key: p.idempotencyKey, p_customer: p.customerId || null,
    p_tenders: p.tenders, p_discount: p.discountMinor, p_items: p.lines, p_coupon: p.couponCode || null,
    p_exchange: p.exchangeRefundId || null, p_held: p.heldCartId || null, p_credit: Boolean(p.credit), p_points: p.points ?? 0,
  }) : await client.rpc("complete_sale_split", {
    p_organization_id: organizationId, p_branch_id: p.branchId, p_idempotency_key: p.idempotencyKey, p_customer_id: p.customerId || null,
    p_payments: p.tenders, p_discount_minor: p.discountMinor, p_items: p.lines, p_coupon_code: p.couponCode || null,
    p_exchange_refund_id: p.exchangeRefundId || null, p_held_cart_id: p.heldCartId || null,
  });
  if (error) {
    if (error.code === "42501") return { ok: false, permanent: true, error: "You do not have permission to sell from this branch." };
    if (error.code === "22023") return { ok: false, permanent: true, error: error.message.slice(0, 160) };
    if (special && ["PGRST202", "42883"].includes(error.code)) {
      return { ok: false, permanent: true, error: "Khata and loyalty checkout are temporarily unavailable. Your cart is still open." };
    }
    return { ok: false, permanent: false, error: "The sale was not completed. Please try again." };
  }
  const r = data as { sale_id: string; invoice_number: string; total_minor: number };
  revalidatePath("/workspace"); revalidatePath("/workspace/pos");
  if (p.credit) revalidatePath("/workspace/customers/khata");
  return { ok: true, saleId: r.sale_id, invoiceNumber: String(r.invoice_number), totalMinor: String(r.total_minor) };
}

export async function completeSaleSplit(_state: CheckoutState, form: FormData): Promise<CheckoutState> {
  let payload: unknown;
  try { payload = JSON.parse(String(form.get("payload") ?? "")); } catch { return { error: "Your cart is invalid. Please review the items." }; }
  const out = await runSale(payload);
  if (!out.ok) return { error: out.error };
  redirect("/workspace/sales/" + out.saleId + "?completed=1");
}
/** Replays a sale that was saved on this device while offline. Safe to repeat: the idempotency key makes the database return the same sale. */
export async function syncOfflineSale(payload: unknown): Promise<SaleOutcome> { return runSale(payload); }

export async function posCustomerAccount(customerId: string): Promise<{ points: number; balance_minor: string } | null> {
  if (!z.uuid().safeParse(customerId).success) return null;
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const { data, error } = await client.rpc("retail_customer_account", { p_org: organizationId, p_customer: customerId });
  return error ? null : data;
}

export type CouponPreview = { valid: boolean; message: string; code?: string; kind?: "percent" | "fixed"; value?: number; minSubtotalMinor?: number; maxDiscountMinor?: number | null };
export async function previewCoupon(code: string, baseMinor: string): Promise<CouponPreview> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  if (!/^\d{1,12}$/.test(baseMinor) || !z.string().trim().min(1).max(30).safeParse(code).success) return { valid: false, message: "Enter a coupon code" };
  const { data, error } = await client.rpc("validate_coupon", { p_organization_id: organizationId, p_code: code, p_base_minor: baseMinor });
  if (error) return { valid: false, message: "Coupon could not be checked" };
  const d = data as { valid: boolean; message: string; code?: string; kind?: "percent" | "fixed"; value?: number | string; min_subtotal_minor?: number | string; max_discount_minor?: number | string | null };
  return { valid: d.valid, message: d.message, code: d.code, kind: d.kind, value: d.value === undefined ? undefined : Number(d.value),
    minSubtotalMinor: d.min_subtotal_minor === undefined ? undefined : Number(d.min_subtotal_minor), maxDiscountMinor: d.max_discount_minor == null ? null : Number(d.max_discount_minor) };
}

export type HeldCart = { id: string; label: string | null; created_at: string; payload: { lines: { productId: string; quantity: number; discount?: string }[]; discount?: string; customerId?: string }; branch_id: string };
export async function loadHeldCartProducts(productIds: string[]): Promise<PosProduct[]> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const ids = z.array(z.uuid()).min(1).max(100).parse(productIds);
  const { data, error } = await client.from("products")
    .select("id,name,sku,barcode,selling_price_minor,category_id,tax_classification,variant_label")
    .eq("organization_id", organizationId).eq("active", true).in("id", ids);
  if (error) throw new Error("Unable to load held cart items");
  return withStock(client, organizationId, data ?? []);
}
export async function holdCart(branchId: string, label: string, payload: HeldCart["payload"]): Promise<{ id?: string; error?: string }> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  if (!z.uuid().safeParse(branchId).success) return { error: "Choose a branch first." };
  const { data, error } = await client.rpc("hold_cart", { p_organization_id: organizationId, p_branch_id: branchId, p_label: label.slice(0, 60), p_payload: payload });
  if (error) return { error: error.code === "22023" ? error.message.slice(0, 120) : "The cart could not be held." };
  return { id: data as string };
}
export async function discardHeldCart(id: string): Promise<{ ok: boolean }> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  if (!z.uuid().safeParse(id).success) return { ok: false };
  const { error } = await client.rpc("discard_held_cart", { p_organization_id: organizationId, p_id: id });
  return { ok: !error };
}
