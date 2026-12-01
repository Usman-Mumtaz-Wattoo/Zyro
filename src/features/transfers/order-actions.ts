"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "42501"]);
const PATH = "/workspace/transfers/orders";
const go = (key: "error" | "ok", text: string): never => redirect(`${PATH}?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : e.message.includes("Insufficient") || e.message.toLowerCase().includes("negative") ? "Not enough stock at the source branch for one of the products." : fallback);
const refresh = () => revalidatePath(PATH);

export async function createTransferOrder(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const head = z.object({ source: z.uuid(), destination: z.uuid(), requestKey: z.uuid(), notes: z.string().trim().max(500) })
    .safeParse({ source: form.get("source"), destination: form.get("destination"), requestKey: form.get("requestKey"), notes: form.get("notes") ?? "" });
  if (!head.success) return go("error", "Choose a source and a destination branch.");
  const items: { product_id: string; quantity: number }[] = [];
  for (let i = 0; i < 8; i++) {
    const pid = String(form.get(`product${i}`) ?? ""), qty = String(form.get(`qty${i}`) ?? "").trim();
    if (!pid && !qty) continue;
    const p = z.uuid().safeParse(pid);
    if (!p.success || !/^\d{1,7}$/.test(qty) || Number(qty) < 1) return go("error", "Each line needs a product and a whole quantity of 1 or more.");
    items.push({ product_id: p.data, quantity: Number(qty) });
  }
  if (!items.length) return go("error", "Add at least one product.");
  const { error } = await client.rpc("create_transfer_order", { p_organization_id: organizationId, p_source: head.data.source, p_destination: head.data.destination, p_items: items, p_notes: head.data.notes || null, p_request_key: head.data.requestKey });
  if (error) return fail(error, "Could not create the transfer.");
  refresh();
  return go("ok", "Transfer created as a draft. Dispatch it when the goods leave.");
}

const idOf = (form: FormData) => z.uuid().safeParse(form.get("transferId"));

export async function dispatchTransfer(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const id = idOf(form); if (!id.success) return go("error", "Invalid transfer.");
  const { error } = await client.rpc("dispatch_transfer", { p_organization_id: organizationId, p_transfer_id: id.data });
  if (error) return fail(error, "Could not dispatch the transfer.");
  refresh(); revalidatePath("/workspace/inventory");
  return go("ok", "Transfer dispatched. Stock has left the source branch.");
}

export async function cancelTransfer(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const id = idOf(form); if (!id.success) return go("error", "Invalid transfer.");
  const { error } = await client.rpc("cancel_transfer", { p_organization_id: organizationId, p_transfer_id: id.data });
  if (error) return fail(error, "Could not cancel the transfer.");
  refresh(); revalidatePath("/workspace/inventory");
  return go("ok", "Transfer cancelled.");
}

export async function receiveTransfer(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const id = idOf(form), key = z.uuid().safeParse(form.get("requestKey"));
  if (!id.success || !key.success) return go("error", "Invalid transfer.");
  const lines: { product_id: string; quantity: number }[] = [];
  for (const [name, value] of form.entries()) {
    if (!name.startsWith("recv:")) continue;
    const raw = String(value).trim(), pid = z.uuid().safeParse(name.slice(5));
    if (raw === "" || raw === "0") continue;
    if (!pid.success || !/^\d{1,7}$/.test(raw)) return go("error", "Received quantities must be whole numbers.");
    lines.push({ product_id: pid.data, quantity: Number(raw) });
  }
  if (!lines.length) return go("error", "Enter the quantity you received for at least one product.");
  const { data, error } = await client.rpc("receive_transfer", { p_organization_id: organizationId, p_transfer_id: id.data, p_lines: lines, p_request_key: key.data });
  if (error) return fail(error, "Could not record the receipt.");
  refresh(); revalidatePath("/workspace/inventory");
  return go("ok", data === "received" ? "Transfer fully received." : "Receipt recorded. The rest is still on the way.");
}

export async function closeTransferShort(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const p = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(240) }).safeParse({ id: form.get("transferId"), reason: form.get("reason") });
  if (!p.success) return go("error", "Enter a reason of 3-240 characters.");
  const { error } = await client.rpc("close_transfer_short", { p_organization_id: organizationId, p_transfer_id: p.data.id, p_reason: p.data.reason });
  if (error) return fail(error, "Could not close the transfer.");
  refresh();
  return go("ok", "Transfer closed with the shortage recorded.");
}
