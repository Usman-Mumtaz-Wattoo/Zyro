import { singleValueParams } from "@/lib/query-params";
import Link from "next/link";
import { z } from "zod";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { Checkout } from "@/features/pos/checkout";
import { type HeldCart } from "@/features/pos/actions";

export default async function PosPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { exchange } = singleValueParams(await searchParams);
  const { client, organizationId, can, branches } = await requireWorkspace();
  if (!can("pos.sell")) return <main className="workspace"><section className="setup-card"><h1>POS access needed</h1><p>Your role does not allow checkout.</p></section></main>;
  const [productsResult, customersResult, taxResult, categoriesResult, heldResult] = await Promise.all([
    client.from("products").select("id,name,sku,barcode,selling_price_minor,category_id,tax_classification,variant_label,inventory(branch_id,quantity)").eq("organization_id", organizationId).eq("active", true).order("name").limit(500),
    client.from("customers").select("id,full_name,phone").eq("organization_id", organizationId).order("full_name").limit(500),
    client.from("tax_configurations").select("cash_basis_points,card_basis_points,invoice_charge_minor,fbr_enabled,pra_enabled,pra_basis_points").eq("organization_id", organizationId).single(),
    client.from("categories").select("id,name").eq("organization_id", organizationId).order("name"),
    client.from("held_carts").select("id,label,created_at,branch_id,payload").eq("organization_id", organizationId).order("created_at", { ascending: false }),
  ]);
  if (productsResult.error || customersResult.error || taxResult.error) throw new Error("Unable to load checkout catalog");
  const products = (productsResult.data ?? []).map(({ inventory, ...product }) => ({
    ...product, stock: Object.fromEntries(inventory.map(row => [row.branch_id, Number(row.quantity)])),
  }));
  const heldCarts = (heldResult.error ? [] : heldResult.data ?? []) as unknown as HeldCart[];
  const exchangeRefundId = z.uuid().safeParse(exchange).data ?? "";
  return <main className="workspace pos-workspace">
    <Link className="eyebrow" href="/workspace">← WORKSPACE</Link>
    {heldResult.error && <p role="alert" className="error">Unable to load saved carts. Refresh before resuming a held sale.</p>}
    {!branches.length ? <section className="setup-card"><h1>No branch access</h1><p>Ask your business owner to assign you to an active branch.</p></section>
      : !products.length ? <section className="setup-card"><h1>Your catalog is empty</h1><p>Add active products before starting checkout.</p><Link href="/workspace/catalog/new">Add a product →</Link></section>
      : <Checkout products={products} branches={branches} customers={customersResult.data ?? []} tax={taxResult.data} categories={categoriesResult.data ?? []} heldCarts={heldCarts} exchangeRefundId={exchangeRefundId} />}
    {products.length === 500 && <p className="small-note">The first 500 products are shown initially. Search the entire catalog to find more.</p>}
  </main>;
}
