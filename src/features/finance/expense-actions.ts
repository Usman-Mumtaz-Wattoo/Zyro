"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/finance?${key}=${encodeURIComponent(text)}`);
const optional = (max: number) => z.string().trim().max(max).transform(v => v || null);

// Amount is typed in rupees; convert with string math so no float rounding can alter money.
function toMinor(raw: string): bigint | null {
  const m = /^(\d{1,10})(?:\.(\d{1,2}))?$/.exec(raw.trim().replace(/,/g, ""));
  return m ? BigInt(m[1]) * 100n + BigInt((m[2] ?? "").padEnd(2, "0") || "0") : null;
}

export async function recordExpense(form: FormData) {
  const { client, organizationId } = await requireWorkspace("finance.write");
  const parsed = z.object({
    branchId: z.uuid(), requestKey: z.uuid(), category: z.string().trim().min(2).max(60),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), method: z.enum(["cash", "bank", "card", "other"]),
    payee: optional(160), reference: optional(80), notes: optional(500), amount: z.string(),
  }).safeParse(Object.fromEntries(["branchId", "requestKey", "category", "date", "method", "payee", "reference", "notes", "amount"].map(k => [k, form.get(k) ?? ""])));
  const minor = parsed.success ? toMinor(parsed.data.amount) : null;
  if (!parsed.success || minor === null || minor < 1n) return go("error", "Enter a category, a valid date and an amount like 2500 or 2500.50.");
  const { error } = await client.rpc("record_expense", {
    p_organization_id: organizationId, p_branch_id: parsed.data.branchId, p_category: parsed.data.category, p_amount_minor: minor.toString(),
    p_expense_date: parsed.data.date, p_payee: parsed.data.payee, p_payment_method: parsed.data.method, p_reference: parsed.data.reference,
    p_notes: parsed.data.notes, p_request_key: parsed.data.requestKey,
  });
  if (error) return go("error", error.code && SAFE_CODES.has(error.code) ? error.message : "Could not record the expense.");
  revalidatePath("/workspace/finance");
  return go("ok", "Expense recorded.");
}

export async function voidExpense(form: FormData) {
  const { client, organizationId } = await requireWorkspace("finance.write");
  const parsed = z.object({ id: z.uuid(), reason: z.string().trim().min(3).max(240) }).safeParse({ id: form.get("expenseId"), reason: form.get("reason") });
  if (!parsed.success) return go("error", "Enter a reason of 3-240 characters to void an expense.");
  const { error } = await client.rpc("void_expense", { p_organization_id: organizationId, p_expense_id: parsed.data.id, p_reason: parsed.data.reason });
  if (error) return go("error", error.code && SAFE_CODES.has(error.code) ? error.message : "Could not void the expense.");
  revalidatePath("/workspace/finance");
  return go("ok", "Expense voided.");
}
