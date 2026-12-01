"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/lib/permissions/workspace";

const SAFE_CODES = new Set(["22023", "23505", "42501"]);
const go = (key: "error" | "ok", text: string): never => redirect(`/workspace/suppliers?${key}=${encodeURIComponent(text)}`);
const optional = (max: number) => z.string().trim().max(max).transform(v => v || null);
const schema = z.object({
  name: z.string().trim().min(2).max(160), phone: optional(40), email: optional(160), address: optional(300),
  contactPerson: optional(120), taxNumber: optional(40), notes: optional(1000),
  terms: z.string().trim().regex(/^\d{0,3}$/).transform(v => (v === "" ? null : Number(v))),
});
const read = (form: FormData) => schema.safeParse(Object.fromEntries(["name", "phone", "email", "address", "contactPerson", "taxNumber", "notes", "terms"].map(k => [k, form.get(k) ?? ""])));

export async function createSupplier(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const p = read(form);
  if (!p.success) return go("error", "Enter a supplier name (2-160 characters) and valid details.");
  const { data, error } = await client.rpc("save_supplier", { p_organization_id: organizationId, p_name: p.data.name, p_phone: p.data.phone, p_email: p.data.email, p_address: p.data.address });
  if (error) return go("error", error.code && SAFE_CODES.has(error.code) ? error.message : "Could not save the supplier.");
  const extra = await client.rpc("update_supplier", { p_organization_id: organizationId, p_supplier_id: data as string, p_name: p.data.name, p_phone: p.data.phone, p_email: p.data.email, p_address: p.data.address, p_contact_person: p.data.contactPerson, p_tax_number: p.data.taxNumber, p_payment_terms_days: p.data.terms, p_notes: p.data.notes, p_active: true });
  revalidatePath("/workspace/suppliers"); revalidatePath("/workspace/purchasing");
  if (extra.error) return go("error", "Supplier created, but some details were not saved: " + (extra.error.code && SAFE_CODES.has(extra.error.code) ? extra.error.message : "try editing it."));
  return go("ok", "Supplier added.");
}

export async function updateSupplier(form: FormData) {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const id = z.uuid().safeParse(form.get("supplierId"));
  const p = read(form);
  if (!id.success || !p.success) return go("error", "Enter a supplier name (2-160 characters) and valid details.");
  const { error } = await client.rpc("update_supplier", { p_organization_id: organizationId, p_supplier_id: id.data, p_name: p.data.name, p_phone: p.data.phone, p_email: p.data.email, p_address: p.data.address, p_contact_person: p.data.contactPerson, p_tax_number: p.data.taxNumber, p_payment_terms_days: p.data.terms, p_notes: p.data.notes, p_active: form.get("active") === "true" });
  if (error) return go("error", error.code && SAFE_CODES.has(error.code) ? error.message : "Could not update the supplier.");
  revalidatePath("/workspace/suppliers"); revalidatePath("/workspace/purchasing");
  return go("ok", "Supplier updated.");
}
