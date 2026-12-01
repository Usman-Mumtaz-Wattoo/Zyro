import Link from "next/link";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { Checkout } from "@/features/pos/checkout";

export default async function PosPage() {
  const { client, organizationId, can } = await requireWorkspace();
  if (!can("pos.sell")) return <main className="workspace"><section className="setup-card"><h1>POS access needed</h1><p>Your role does not allow checkout.</p></section></main>;
  const [branchesResult, productsResult, customersResult, taxResult, categoriesResult] = await Promise.all([
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
    client.from("products").select("id,name,sku,barcode,selling_price_minor,category_id,tax_classification").eq("organization_id", organizationId).eq("active", true).order("name").limit(500),
    client.from("customers").select("id,full_name,phone").eq("organization_id", organizationId).order("full_name").limit(500),
    client.from("tax_configurations").select("cash_basis_points,card_basis_points,invoice_charge_minor,fbr_enabled,pra_enabled,pra_basis_points").eq("organization_id", organizationId).single(),
    client.from("categories").select("id,name").eq("organization_id", organizationId).order("name"),
  ]);
  if (branchesResult.error || productsResult.error || customersResult.error || taxResult.error) throw new Error("Unable to load checkout catalog");
  const branches = branchesResult.data ?? [];
  const products = productsResult.data ?? [];
  return <main className="workspace pos-workspace">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    {!branches.length ? <section className="setup-card"><h1>No branch access</h1><p>Ask your business owner to assign you to an active branch.</p></section>
      : !products.length ? <section className="setup-card"><h1>Your catalog is empty</h1><p>Add active products before starting checkout.</p><Link href="/workspace/catalog/new">Add a product →</Link></section>
      : <Checkout products={products} branches={branches} customers={customersResult.data ?? []} tax={taxResult.data} categories={categoriesResult.data ?? []} />}
    {products.length === 500 && <p className="small-note">The first 500 products are shown initially. Search the entire catalog to find more.</p>}
  </main>;
}
