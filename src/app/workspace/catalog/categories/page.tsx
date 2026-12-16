import { WorkspaceTabs } from "@/components/workspace-tabs";
import { catalogTabs } from "@/features/catalog/tabs";
import { singleValueParams } from "@/lib/query-params";
import { Tags as SectionIcon } from "lucide-react";
import Link from "next/link";
import { CategoryForm } from "@/features/catalog/forms";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { getPageRange, getPageWindow } from "@/lib/page-window";

export default async function Categories({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const params = singleValueParams(await searchParams);
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.page ?? "1", 10) || 1));
  const { data, error } = await client.from("categories")
    .select("id,name").eq("organization_id", organizationId).order("name").order("id")
    .range(...getPageRange(page));
  if (error) throw new Error("Unable to load categories");
  const { items: categories, hasNextPage } = getPageWindow(data ?? []);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/catalog">← PRODUCT CATALOG</Link>
    <header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Categories</h1><p className="muted">Organize products for faster catalog browsing.</p></div><Link className="button secondary" href="/workspace/catalog/new">Add product</Link></header>
    <WorkspaceTabs label="Product catalog" selected="/workspace/catalog/categories" tabs={catalogTabs} />
    <div className="content-columns">
      <section className="panel">
        <div className="panel-heading"><div><h2>Category list</h2><p>Select one to see its products.</p></div></div>
        <div className="category-list">{categories.map(category => <div className="category-row" key={category.id}><Link href={`/workspace/catalog?${new URLSearchParams({ category: category.id })}`}>{category.name}</Link><Link className="category-edit" href={`/workspace/catalog/categories/${category.id}`}>Rename</Link></div>)}</div>
        {!categories.length && <p className="empty-state">No categories yet. Add one to organize your products.</p>}
        <nav className="pagination" aria-label="Category pages">{page > 1 && <Link href={`?page=${page - 1}`}>Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={`?page=${page + 1}`}>Next</Link>}</nav>
      </section>
      <aside className="setup-card"><h2>Add a category</h2><p className="muted">New categories appear in product forms and catalog filters.</p><CategoryForm /></aside>
    </div>
  </main>;
}
