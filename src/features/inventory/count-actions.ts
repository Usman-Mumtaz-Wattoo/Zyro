"use server";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

// Only errors raised by our own RPCs carry safe, user-facing text.
const SAFE_CODES = new Set(["22023", "42501"]);
const msg = (e: { code?: string; message: string }, fallback: string) => encodeURIComponent(e.code && SAFE_CODES.has(e.code) ? e.message : fallback);
const back = (path: string, key: "error" | "ok", text: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}${key}=${text}&refresh=${randomUUID()}`);

export async function startCount(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const parsed = z.object({ branchId: z.uuid(), name: z.string().trim().min(2).max(120) }).safeParse({ branchId: form.get("branchId"), name: form.get("name") });
  if (!parsed.success) return back("/workspace/inventory", "error", encodeURIComponent("Choose a branch and enter a count name of 2-120 characters."));
  const { data, error } = await client.rpc("start_stock_count", { p_organization_id: organizationId, p_branch_id: parsed.data.branchId, p_name: parsed.data.name });
  if (error) return back("/workspace/inventory", "error", msg(error, "Could not start the count."));
  revalidatePath("/workspace/inventory");
  redirect(`/workspace/inventory/counts/${data as string}`);
}

export async function saveCountLines(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const countId = z.uuid().safeParse(form.get("countId"));
  if (!countId.success) redirect("/workspace/inventory");
  const path = `/workspace/inventory/counts/${countId.data}`;
  const lines: { product_id: string; counted_qty: number | null }[] = [];
  for (const [key, value] of form.entries()) {
    if (!key.startsWith("qty:")) continue;
    const id = z.uuid().safeParse(key.slice(4));
    const raw = String(value).trim();
    if (!id.success || raw === "") continue; // blank = not counted yet
    if (!/^\d{1,9}$/.test(raw)) return back(path, "error", encodeURIComponent("Counted quantities must be whole numbers, 0 or more."));
    lines.push({ product_id: id.data, counted_qty: Number(raw) });
  }
  const { error } = await client.rpc("save_stock_count_lines", { p_organization_id: organizationId, p_count_id: countId.data, p_lines: lines });
  if (error) return back(path, "error", msg(error, "Could not save the count."));
  return back(path, "ok", encodeURIComponent(`Saved ${lines.length} counted line(s).`));
}

export async function applyCount(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const countId = z.uuid().safeParse(form.get("countId"));
  if (!countId.success) redirect("/workspace/inventory");
  const path = `/workspace/inventory/counts/${countId.data}`;
  if (form.get("confirm") !== "yes") return back(path, "error", encodeURIComponent("Tick the confirmation box to apply the count."));
  const { data, error } = await client.rpc("apply_stock_count", { p_organization_id: organizationId, p_count_id: countId.data });
  if (error) return back(path, "error", msg(error, "Could not apply the count."));
  const r = data as { adjusted_lines: number; net_units: number };
  revalidatePath("/workspace/inventory");
  return back(path, "ok", encodeURIComponent(`Count applied: ${r.adjusted_lines} line(s) adjusted, net ${r.net_units} unit(s).`));
}

export async function cancelCount(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const countId = z.uuid().safeParse(form.get("countId"));
  if (!countId.success) redirect("/workspace/inventory");
  const { error } = await client.rpc("cancel_stock_count", { p_organization_id: organizationId, p_count_id: countId.data });
  if (error) return back(`/workspace/inventory/counts/${countId.data}`, "error", msg(error, "Could not cancel the count."));
  revalidatePath("/workspace/inventory");
  redirect("/workspace/inventory?ok=" + encodeURIComponent("Count cancelled."));
}
