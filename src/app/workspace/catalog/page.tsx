import { WorkspaceTabs } from "@/components/workspace-tabs";
import { catalogTabs } from "@/features/catalog/tabs";
import { singleValueParams } from "@/lib/query-params";
import { Package as SectionIcon } from "lucide-react";
import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { formatMoney } from "@/lib/money/calculate";
import { getPageRange, getPageWindow } from "@/lib/page-window";
import { z } from "zod";

export default async function Catalog({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId, can } = await requireWorkspace();
  const params = singleValueParams(await searchParams);
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 80) : "";
  const mode = params.mode === "sku" || params.mode === "barcode" ? params.mode : "name";
  const page = Math.max(1, Math.min(10000, Number.parseInt(params.page ?? "1", 10) || 1));
  const archived = params.archived === "true";
  const category = params.category === "uncategorized" ? "uncategorized" : z.uuid().safeParse(params.category).success ? params.category! : "";
  let request = client.from("products").select("id,name,sku,selling_price_minor,tax_classification,active")
    .eq("organization_id", organizationId).eq("active", !archived).order("name").order("id");
  if (category === "uncategorized") request = request.is("category_id", null);
  else if (category) request = request.eq("category_id", category);
  if (query) {
    const escaped = query.replace(/[\\%_]/g, "\\$&");
    request = mode === "name" ? request.ilike("name", `%${escaped}%`) : request.ilike(mode, escaped);
  }
  const [{ data: categories, error: categoryError }, { data, error }] = await Promise.all([
    client.from("categories").select("id,name").eq("organization_id", organizationId).order("name").limit(500),
    request.range(...getPageRange(page)),
  ]);
  if (categoryError) throw new Error("Unable to load categories");
  if (error) throw new Error("Unable to load catalog");
  const { items: products, hasNextPage } = getPageWindow(data ?? []);
  const href = (p: number) => `/workspace/catalog?${new URLSearchParams({ page: String(p), q: query, mode, archived: String(archived), category })}`;
  return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace">← WORKSPACE</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>Product catalog</h1><p className="muted">Prices, product details and branch stock.</p></div>{can("catalog.write") && <div className="header-actions"><Link className="button secondary" prefetch={false} href="/workspace/catalog/labels">Print barcode stickers</Link><Link className="button" href="/workspace/catalog/new">Add product</Link></div>}</header>
    {can("catalog.write") && <WorkspaceTabs label="Product catalog" selected="/workspace/catalog" tabs={catalogTabs} />}
    <form className="search-bar"><label>Search<input name="q" defaultValue={query} maxLength={80} placeholder="Product name, SKU or barcode" /></label><label>Match<select name="mode" defaultValue={mode}><option value="name">Name contains</option><option value="sku">SKU</option><option value="barcode">Barcode</option></select></label><label>Category<select name="category" defaultValue={category}><option value="">All categories</option><option value="uncategorized">Uncategorized</option>{(categories ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label><label>Status<select name="archived" defaultValue={String(archived)}><option value="false">Active</option><option value="true">Archived</option></select></label><button className="button">Search</button>{(query || category || archived || mode !== "name") && <Link href="/workspace/catalog">Clear filters</Link>}</form>
    <div className="table-wrap"><table><thead><tr><th>Product</th><th>SKU</th><th>Tax class</th><th>Selling price</th><th>Status</th></tr></thead><tbody>{products.map(p => <tr key={p.id}><td><Link prefetch={false} href={`/workspace/catalog/${p.id}`}>{p.name}</Link></td><td>{p.sku}</td><td>{p.tax_classification === "service" ? "Service" : p.tax_classification === "goods" ? "Goods" : "Exempt"}</td><td>{formatMoney(BigInt(p.selling_price_minor))}</td><td>{p.active ? "Active" : "Archived"}</td></tr>)}</tbody></table>{!products.length && <p className="empty-state">{query ? "No products match this search." : archived ? "No archived products." : "Your catalog is empty. Add your first product to begin."}</p>}</div>
    <nav className="pagination" aria-label="Catalog pages">{page > 1 && <Link href={href(page - 1)}>← Previous</Link>}<span>Page {page}</span>{hasNextPage && <Link href={href(page + 1)}>Next →</Link>}</nav>
  </main>;
}
