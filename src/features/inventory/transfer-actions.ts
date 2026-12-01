"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

export type TransferState = { error?: string; message?: string };

export async function transferStock(_state: TransferState, form: FormData): Promise<TransferState> {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const parsed = z.object({
    sourceBranchId: z.uuid(), destinationBranchId: z.uuid(), productId: z.uuid(),
    quantity: z.coerce.number().int().min(1).max(1_000_000_000),
    reason: z.string().trim().min(3).max(240), requestKey: z.uuid(),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success || parsed.data.sourceBranchId === parsed.data.destinationBranchId) {
    return { error: "Choose two different branches and enter valid transfer details." };
  }
  const { error } = await client.rpc("transfer_stock", {
    p_organization_id: organizationId,
    p_source_branch_id: parsed.data.sourceBranchId,
    p_destination_branch_id: parsed.data.destinationBranchId,
    p_product_id: parsed.data.productId,
    p_quantity: parsed.data.quantity,
    p_reason: parsed.data.reason,
    p_request_key: parsed.data.requestKey,
  });
  if (error) return { error: "Transfer could not be completed. Check available stock and your branch access." };
  revalidatePath("/workspace/transfers");
  revalidatePath("/workspace/catalog");
  revalidatePath("/workspace");
  return { message: "Stock transferred and both branch movements recorded." };
}
