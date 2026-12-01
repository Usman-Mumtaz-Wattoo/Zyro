"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { parseMoney } from "../../lib/money/calculate";
import { requireOwner } from "./access";

export type ReportActionState = { error: string | null; success: boolean };
const reportSchema = z.object({
  organization: z.uuid(),
  method: z.enum(["BANK_TRANSFER", "CASH", "OTHER"]),
  reference: z.string().trim().min(3).max(120),
  amount: z.string().min(1).max(20),
});

export async function recordPaymentReport(_previous: ReportActionState, form: FormData): Promise<ReportActionState> {
  const { client } = await requireOwner();
  const input = reportSchema.safeParse({
    organization: form.get("organization"), method: form.get("method"),
    reference: form.get("reference"), amount: form.get("amount"),
  });
  if (!input.success) return { error: "Enter a valid business ID, method, reference and amount.", success: false };
  let amount: bigint;
  try { amount = parseMoney(input.data.amount); }
  catch { return { error: "Enter a valid PKR amount with at most two decimal places.", success: false }; }
  if (amount === 0n) return { error: "The reported amount must be greater than zero.", success: false };
  const { error } = await client.rpc("record_platform_payment_report", {
    p_organization: input.data.organization, p_method: input.data.method,
    p_reference: input.data.reference, p_amount_minor: amount.toString(),
  });
  if (error) return { error: error.code === "23505" ? "This external reference has already been recorded for the payment method."
    : "Unable to record the report. Check the paid subscription and reference; no payment was verified or activated.", success: false };
  revalidatePath("/platform-admin/payments");
  return { error: null, success: true };
}

export async function retractPaymentReport(_previous: ReportActionState, form: FormData): Promise<ReportActionState> {
  const { client } = await requireOwner();
  const parsed = z.object({ id: z.uuid(), reason: z.string().trim().min(5).max(250) }).safeParse({
    id: form.get("id"), reason: form.get("reason"),
  });
  if (!parsed.success || form.get("confirm") !== "on") {
    return { error: "Enter a reason and confirm that this report should be retracted.", success: false };
  }
  const { error } = await client.rpc("retract_platform_payment_report", {
    p_report: parsed.data.id, p_reason: parsed.data.reason,
  });
  if (error) return { error: "Unable to retract this report. No other records were changed.", success: false };
  revalidatePath("/platform-admin/payments");
  return { error: null, success: true };
}
