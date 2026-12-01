"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseRupeesToMinor } from "@/lib/money/parse";

const SAFE_CODES = new Set(["22023", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/registers?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : fallback);
const BAD_AMOUNT = "Enter an amount like 2500 or 2500.50.";

export async function openRegister(form: FormData) {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const p = z.object({ branchId: z.uuid(), requestKey: z.uuid() }).safeParse({ branchId: form.get("branchId"), requestKey: form.get("requestKey") });
  const minor = parseRupeesToMinor(String(form.get("float") ?? ""));
  if (!p.success || minor === null) return go("error", BAD_AMOUNT);
  const { error } = await client.rpc("open_register", { p_organization_id: organizationId, p_branch_id: p.data.branchId, p_opening_float_minor: minor.toString(), p_request_key: p.data.requestKey });
  if (error) return fail(error, "Could not open the register.");
  revalidatePath("/workspace/registers");
  return go("ok", "Register opened.");
}

export async function cashMovement(form: FormData) {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const p = z.object({ sessionId: z.uuid(), requestKey: z.uuid(), kind: z.enum(["cash_in", "cash_out"]), reason: z.string().trim().min(3).max(200) })
    .safeParse({ sessionId: form.get("sessionId"), requestKey: form.get("requestKey"), kind: form.get("kind"), reason: form.get("reason") });
  const minor = parseRupeesToMinor(String(form.get("amount") ?? ""));
  if (!p.success || minor === null || minor < 1n) return go("error", "Enter an amount and a reason of 3-200 characters.");
  const { error } = await client.rpc("record_cash_movement", { p_organization_id: organizationId, p_session_id: p.data.sessionId, p_kind: p.data.kind, p_amount_minor: minor.toString(), p_reason: p.data.reason, p_request_key: p.data.requestKey });
  if (error) return fail(error, "Could not record the cash movement.");
  revalidatePath("/workspace/registers");
  return go("ok", "Cash movement recorded.");
}

export async function closeRegister(form: FormData) {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const id = z.uuid().safeParse(form.get("sessionId"));
  const minor = parseRupeesToMinor(String(form.get("counted") ?? ""));
  if (!id.success || minor === null) return go("error", BAD_AMOUNT);
  const notes = String(form.get("notes") ?? "").trim().slice(0, 500);
  const { data, error } = await client.rpc("close_register", { p_organization_id: organizationId, p_session_id: id.data, p_counted_cash_minor: minor.toString(), p_notes: notes || null });
  if (error) return fail(error, "Could not close the register.");
  const v = Number((data as { variance_minor: number | string }).variance_minor);
  revalidatePath("/workspace/registers");
  return go("ok", v === 0 ? "Register closed. The drawer matched exactly." : `Register closed with a ${v > 0 ? "surplus" : "shortage"} of PKR ${(Math.abs(v) / 100).toFixed(2)}.`);
}
