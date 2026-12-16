import { WorkspaceTabs } from "@/components/workspace-tabs";
import { catalogTabs } from "@/features/catalog/tabs";
import Link from "next/link";
import { Upload } from "lucide-react";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { accessibleBranches } from "@/lib/branch";
import { PageHeader } from "@/components/ui/page";
import { ImportForm } from "@/features/catalog/import-form";

export default async function ImportProductsPage() {
  const { client, organizationId } = await requireWorkspace("catalog.write");
  const branches = await accessibleBranches(client, organizationId);
  return <main className="workspace workspace-panel">
    <Link className="eyebrow" href="/workspace/catalog">← CATALOG</Link>
    <PageHeader icon={Upload} title="Import products" description="Add many products at once from a CSV file saved from Excel or Google Sheets." />
    <WorkspaceTabs label="Product catalog" selected="/workspace/catalog/import" tabs={catalogTabs} />
    <section className="setup-card">
      <h2>File format</h2>
      <p>The first row must name the columns. Required: <code>name</code>, <code>sku</code>, <code>price</code>. Optional: <code>barcode</code>, <code>cost</code>, <code>tax_class</code> (goods, service or exempt; default goods), <code>opening_qty</code> (default 0). Prices are in rupees, for example 250 or 250.50.</p>
      <pre>{"name,sku,barcode,price,cost,tax_class,opening_qty\nTea 200g,TEA-200,8961001,350,240,goods,24"}</pre>
      <p className="muted">Up to 500 products and 512 KB per file. Each product is created on its own, so rows that fail (for example a SKU that already exists) are skipped and listed, and importing the same file twice never creates duplicates.</p>
    </section>
    <ImportForm branches={branches} />
  </main>;
}
