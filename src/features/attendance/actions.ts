"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/attendance?${key}=${encodeURIComponent(text)}`);
const fail = (e: { code?: string; message: string }, fallback: string) => go("error", e.code && SAFE_CODES.has(e.code) ? e.message : fallback);

export async function clockIn(form: FormData) {
  const { client, organizationId } = await requireWorkspace();
  const p = z.object({ branchId: z.uuid(), requestKey: z.uuid() }).safeParse({ branchId: form.get("branchId"), requestKey: form.get("requestKey") });
  if (!p.success) return go("error", "Choose a branch to clock in at.");
  const { error } = await client.rpc("clock_in", { p_organization_id: organizationId, p_branch_id: p.data.branchId, p_request_key: p.data.requestKey });
  if (error) return fail(error, "Could not clock in.");
  revalidatePath("/workspace/attendance");
  return go("ok", "You are clocked in.");
}

export async function clockOut() {
  const { client, organizationId } = await requireWorkspace();
  const { error } = await client.rpc("clock_out", { p_organization_id: organizationId });
  if (error) return fail(error, "Could not clock out.");
  revalidatePath("/workspace/attendance");
  return go("ok", "You are clocked out.");
}

export async function closeShift(form: FormData) {
  const { client, organizationId } = await requireWorkspace("staff.write");
  const p = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(240) }).safeParse({ id: form.get("recordId"), reason: form.get("reason") });
  if (!p.success) return go("error", "Enter a reason of 3-240 characters.");
  const { error } = await client.rpc("close_attendance", { p_organization_id: organizationId, p_record_id: p.data.id, p_clock_out: new Date().toISOString(), p_reason: p.data.reason });
  if (error) return fail(error, "Could not close the shift.");
  revalidatePath("/workspace/attendance");
  return go("ok", "Shift closed.");
}
