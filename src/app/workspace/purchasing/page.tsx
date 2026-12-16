import { ShoppingBasket } from "lucide-react";
import { WorkspaceTabs } from "@/components/workspace-tabs";
import { PageHeader } from "@/components/ui/page";
import { loadOptions } from "@/lib/supabase/options";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { PurchaseForm, SupplierForm } from "@/features/purchasing/forms";

export default async function Purchasing() {
  const { client, organizationId } = await requireWorkspace("inventory.write");
  const [branches, suppliers, products] = await Promise.all([
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
    loadOptions(client, "suppliers", organizationId),
    client.from("products").select("id,name,sku").eq("organization_id", organizationId).eq("active", true).order("name").limit(500),
  ]);
  if (branches.error || suppliers.error || products.error) throw new Error("Unable to load purchasing");

  const productIds = (products.data ?? []).map(product => product.id);
  const costs = productIds.length
    ? await client.from("product_costs").select("product_id,cost_price_minor").eq("organization_id", organizationId).in("product_id", productIds)
    : { data: [], error: null };
  if (costs.error) throw new Error("Unable to load product costs");
  const costByProduct = new Map(costs.data?.map(cost => [cost.product_id, cost.cost_price_minor]));
  const productList = (products.data ?? []).map(product => ({ ...product, cost_price_minor: costByProduct.get(product.id) ?? null }));
  const branchList = branches.data ?? [];
  const supplierList = suppliers.data ?? [];

  return <main className="workspace workspace-panel">
    <PageHeader icon={ShoppingBasket} title="Purchasing" description="Draft a supplier order to restock a branch." />
    <WorkspaceTabs label="Purchasing" selected="/workspace/purchasing" tabs={[
      ["/workspace/purchasing/orders", "Purchase orders"], ["/workspace/purchasing", "+ New PO"], ["/workspace/suppliers", "Suppliers"],
    ]} />
    <div className="content-columns">
      <section className="setup-card">
        <h2>Draft a purchase order</h2>
        {branchList.length && supplierList.length && productList.length
          ? <PurchaseForm branches={branchList} suppliers={supplierList} products={productList} />
          : <p className="notice">Add a branch, supplier and active product before drafting an order.</p>}
      </section>
      <aside className="setup-card"><h2>Add supplier</h2><SupplierForm /></aside>
    </div>
  </main>;
}
