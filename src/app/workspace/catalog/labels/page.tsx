import Link from "next/link";
import { Barcode } from "lucide-react";
import { PageHeader } from "@/components/ui/page";
import { BarcodeLabels } from "@/features/catalog/barcode-labels";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { getPageRange, getPageWindow } from "@/lib/page-window";
import { singleValueParams } from "@/lib/query-params";

export default async function LabelsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const { q, page: requestedPage } = singleValueParams(await searchParams);
  const query = (q ?? "").trim().slice(0, 80);
  const page = Math.min(10000, Math.max(1, Number.parseInt(requestedPage ?? "", 10) || 1));
  let request = client.from("products").select("id,name,sku,barcode").eq("organization_id", organizationId).eq("active", true).order("name").order("id");
  if (query) request = request.ilike("name", "%" + query.replace(/[\\%_]/g, "\\$&") + "%");
  const { data, error } = await request.range(...getPageRange(page));
  if (error) throw new Error("Unable to load products for barcode stickers");
  const { items, hasNextPage } = getPageWindow(data ?? []);
  const href = (n: number) => "?" + new URLSearchParams({ q: query, page: String(n) });

  return <main className="workspace workspace-panel">
    <div className="no-print">
      <PageHeader icon={Barcode} title="Print barcode stickers" description="Select products to print. Stickers use the product barcode or SKU." actions={<Link prefetch={false} className="button secondary" href="/workspace/catalog">Product catalog</Link>} />
      <form className="search-bar"><label>Product name<input name="q" maxLength={80} defaultValue={query} /></label><button className="button secondary">Search</button></form>
    </div>
    <BarcodeLabels key={href(page)} products={items} />
    <nav className="pagination no-print" aria-label="Sticker pages">
      {page > 1 && <Link prefetch={false} href={href(page - 1)}>Previous</Link>}<span>Page {page}</span>
      {hasNextPage && <Link prefetch={false} href={href(page + 1)}>Next</Link>}
    </nav>
  </main>;
}
