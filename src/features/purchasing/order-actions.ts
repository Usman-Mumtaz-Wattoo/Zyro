"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseRupeesToMinor } from "@/lib/money/parse";

const SAFE_CODES = new Set(["22023", "42501"]);
const PATH = "/workspace/purchasing/orders";
const go = (key: "error" | "ok", text: string): never => redirect(`${PATH}?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : fallback);
const refresh = () => { revalidatePath(PATH); revalidatePath("/workspace/purchasing"); revalidatePath("/workspace/inventory"); };
const idOf = (form: FormData) => z.uuid().safeParse(form.get("orderId"));

export async function saveApprovalThreshold(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const raw = String(form.get("threshold") ?? "").trim();
  const minor = raw === "" ? null : parseRupeesToMinor(raw);
  if (raw !== "" && (minor === null || minor < 1n)) return go("error", "Enter an amount like 100000, or leave it empty to turn approvals off.");
  const { error } = await client.rpc("save_purchasing_settings", { p_organization_id: organizationId, p_threshold_minor: minor === null ? null : minor.toString() });
  if (error) return fail(error, "Could not save the approval setting.");
  refresh();
  return go("ok", minor === null ? "Purchase approvals turned off." : "Approval threshold saved.");
}

export async function decideOrder(form: FormData) {
  const { client, organizationId } = await requireWorkspace("settings.write");
  const id = idOf(form);
  if (!id.success) return go("error", "Invalid order.");
  const approve = form.get("decision") === "approve";
  const { error } = await client.rpc("decide_purchase_order", { p_organization_id: organizationId, p_purchase_order_id: id.data, p_approve: approve, p_note: String(form.get("note") ?? "").trim().slice(0, 240) || null });
  if (error) return fail(error, "Could not record the decision.");
  refresh();
  return go("ok", approve ? "Order approved." : "Order rejected and cancelled.");
}

export async function cancelOrder(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const p = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(240) }).safeParse({ id: form.get("orderId"), reason: form.get("reason") });
  if (!p.success) return go("error", "Enter a reason of 3-240 characters.");
  const { error } = await client.rpc("cancel_purchase_order", { p_organization_id: organizationId, p_purchase_order_id: p.data.id, p_reason: p.data.reason });
  if (error) return fail(error, "Could not cancel the order.");
  refresh();
  return go("ok", "Order cancelled.");
}

export async function receiveOrder(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const id = idOf(form), key = z.uuid().safeParse(form.get("requestKey"));
  if (!id.success || !key.success) return go("error", "Invalid order.");
  const lines: { product_id: string; quantity: number }[] = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("recv:")) continue;
    const raw = String(value).trim(), pid = z.uuid().safeParse(name.slice(5));
    if (raw === "" || raw === "0") continue;
    if (!pid.success || !/^\d{1,7}$/.test(raw)) return go("error", "Received quantities must be whole numbers.");
    lines.push({ product_id: pid.data, quantity: Number(raw) });
  }
  if (!lines.length) return go("error", "Enter the quantity received for at least one product.");
  const { data, error } = await client.rpc("receive_purchase_partial", { p_organization_id: organizationId, p_purchase_order_id: id.data, p_lines: lines, p_request_key: key.data });
  if (error) return fail(error, "Could not record the receipt.");
  refresh();
  return go("ok", data === "complete" ? "Order fully received." : "Receipt recorded. The rest is still outstanding.");
}
