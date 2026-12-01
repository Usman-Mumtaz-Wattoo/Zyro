"use server";
import { requireWorkspace } from "@/lib/permissions/workspace";
export async function findScannedInvoice(value: string): Promise<{ saleId?: string; message: string }> {
  const { client, organizationId } = await requireWorkspace("sales.read");
  if (!value.trim() || value.length > 4000) return { message: "Enter a valid invoice reference." };
  const base = () => client.from("tax_authority_submissions").select("sale_id").eq("organization_id", organizationId);
  const [references, payloads] = await Promise.all([
    base().eq("external_invoice_reference", value.trim()).limit(2),
    base().eq("qr_payload", value.trim()).limit(2),
  ]);
  if (references.error || payloads.error) return { message: "Invoice lookup failed. Try again." };
  const ids = [...new Set([...(references.data ?? []), ...(payloads.data ?? [])].map(row => row.sale_id))];
  if (ids.length !== 1) return { message: ids.length ? "This reference matches multiple records. Use Sales History." : "No matching invoice in your accessible business records." };
  return { saleId: ids[0], message: "Local invoice found. This is not official FBR verification." };
}
