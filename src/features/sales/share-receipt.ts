"use server";

import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";

export async function issueReceiptShare(saleId: string) {
  if (!z.uuid().safeParse(saleId).success) return null;
  const { client, organizationId } = await requireWorkspace("sales.read");
  const { data, error } = await client.rpc("issue_receipt_share", { p_org: organizationId, p_sale: saleId });
  return error || typeof data !== "string" ? null : data;
}
