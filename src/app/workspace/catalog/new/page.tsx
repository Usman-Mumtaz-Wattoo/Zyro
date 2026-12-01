import { PackagePlus as SectionIcon } from "lucide-react";
import { loadOptions } from "@/lib/supabase/options";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { CategoryForm, ProductForm } from "@/features/catalog/forms";
export default async function NewProduct() {
  const { client, organizationId, role } = await requireWorkspace("catalog.write");
  const { data, error } = await loadOptions(client, "categories", organizationId);
  const branches = role === "OWNER" || role === "MANAGER" ? await client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name") : { data: [], error: null };
  if (branches.error) throw new Error("Unable to load branches");
  if (error) throw new Error("Unable to load categories");
  return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace/catalog">← CATALOG</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Add a product</h1></div></header><div className="content-columns"><section className="setup-card"><h2>Product details</h2><ProductForm categories={data ?? []} branches={branches.data ?? []} /></section><aside className="setup-card"><h2>Organize your catalog</h2><p className="muted">Create a category, then select it in the product form.</p><CategoryForm /></aside></div></main>;
}


