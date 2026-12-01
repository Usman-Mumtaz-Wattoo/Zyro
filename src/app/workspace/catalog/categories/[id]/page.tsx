import { Tags as SectionIcon } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { RenameCategoryForm } from "@/features/catalog/forms";
import { requireWorkspace } from "@/lib/permissions/workspace";

export default async function EditCategory({ params }: { params: Promise<{ id: string }> }) {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const { id } = await params;
  const { data: category, error } = await client.from("categories").select("id,name")
    .eq("organization_id", organizationId).eq("id", id).maybeSingle();
  if (error || !category) notFound();
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/catalog/categories">← CATEGORIES</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Rename category</h1><p className="muted">Products stay in this category when its name changes.</p></div></header>
    <section className="setup-card" style={{ maxWidth: 560 }}>
      <RenameCategoryForm id={category.id} name={category.name} />
      <p className="small-note">Category names must be unique within your business.</p>
    </section>
  </main>;
}
