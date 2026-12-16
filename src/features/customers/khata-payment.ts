"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { parseMoney } from "@/lib/money/calculate";

export async function recordKhataPayment(form: FormData): Promise<{ error?: string }> {
  const { client, organizationId } = await requireWorkspace("pos.sell");
  const data = z.object({ customer: z.uuid(), branch: z.uuid(), key: z.uuid(), amount: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/) }).safeParse(Object.fromEntries(form));
  if (!data.success) return { error: "Check the branch and amount." };
  const amount = parseMoney(data.data.amount);
  const { error } = await client.rpc("record_khata_payment", { p_org: organizationId, p_branch: data.data.branch, p_customer: data.data.customer, p_request: data.data.key, p_amount: amount.toString() });
  if (error) return { error: error.code === "22023" ? error.message : "Payment could not be recorded. Try again." };
  revalidatePath(`/workspace/customers/${data.data.customer}`);
  revalidatePath("/workspace/customers/khata");
  return {};
}
