import { singleValueParams } from "@/lib/query-params";
import { Package as SectionIcon } from "lucide-react";
import { loadOptions } from "@/lib/supabase/options";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { notFound } from "next/navigation";
import { requireWorkspace } from "@/lib/permissions/workspace";
import { formatMoney } from "@/lib/money/calculate";
import { ProductForm, ProductStatusForm, StockForm } from "@/features/catalog/forms";
import { z } from "zod";
import { saveVariant } from "@/features/catalog/variant-actions";

export default async function ProductDetails({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const flash = singleValueParams(await searchParams);
  const { client, organizationId, role, can } = await requireWorkspace();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const { data: product, error } = await client.from("products").select("id,name,sku,barcode,category_id,tax_classification,selling_price_minor,active,variant_group_id,variant_label").eq("organization_id", organizationId).eq("id", id).maybeSingle();
  if (error) throw new Error("Unable to load product");
  if (!product) notFound();
  const canEdit = can("catalog.write");
  const canStock = role === "OWNER" || role === "MANAGER";
  const canReadHistory = canStock || can("reports.read");
  const [categoryResult, selectedCategoryResult, costResult, branchResult, stockResult, movementResult] = await Promise.all([
    canEdit ? loadOptions(client, "categories", organizationId) : Promise.resolve({ data: [], error: null }),
    canEdit && product.category_id ? client.from("categories").select("id,name").eq("organization_id", organizationId).eq("id", product.category_id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    canEdit ? client.from("product_costs").select("cost_price_minor").eq("organization_id", organizationId).eq("product_id", id).maybeSingle() : Promise.resolve({ data: null, error: null }),
    client.from("branches").select("id,name").eq("organization_id", organizationId).eq("active", true).order("name"),
    client.from("inventory").select("branch_id,quantity,low_stock_threshold").eq("organization_id", organizationId).eq("product_id", id),
    canReadHistory ? client.from("inventory_movements").select("id,branch_id,quantity_delta,quantity_after,reason,created_at").eq("organization_id", organizationId).eq("product_id", id).order("created_at", { ascending: false }).order("id").limit(25) : Promise.resolve({ data: [], error: null })
  ]);
  if ([categoryResult, selectedCategoryResult, costResult, branchResult, stockResult, movementResult].some(r => r.error)) throw new Error("Unable to load product stock details");
  const categories = [...new Map([...(categoryResult.data ?? []), ...(selectedCategoryResult.data ? [selectedCategoryResult.data] : [])].map(category => [category.id, category])).values()];
  const branches = branchResult.data ?? [];
  const siblings = product.variant_group_id ? (await client.from("products").select("id,name,sku,variant_label").eq("organization_id", organizationId).eq("variant_group_id", product.variant_group_id).neq("id", id).order("variant_label")).data ?? [] : [];
  const others = canEdit ? (await client.from("products").select("id,name,sku").eq("organization_id", organizationId).eq("active", true).neq("id", id).order("name").limit(300)).data ?? [] : [];
  const decimal = (value: string | number) => { const n = BigInt(value); return `${n / 100n}.${String(n % 100n).padStart(2, "0")}`; };
  return <main className="workspace workspace-panel"><Link className="eyebrow" href="/workspace/catalog">← CATALOG</Link><header className="section-banner"><SectionIcon aria-hidden="true" className="section-symbol" /><div><h1>{product.name}</h1><p className="muted">{product.sku} · {product.active ? "Active" : "Archived"} · {formatMoney(BigInt(product.selling_price_minor))}</p></div></header>
    <div className="content-columns"><section className="setup-card"><h2>Product details</h2>{canEdit && product.active ? <ProductForm product={{ id, name: product.name, sku: product.sku, barcode: product.barcode ?? "", categoryId: product.category_id ?? "", taxClassification: product.tax_classification, price: decimal(product.selling_price_minor), cost: decimal(costResult.data?.cost_price_minor ?? 0) }} categories={categories} /> : <p>{product.barcode ? `Barcode: ${product.barcode}` : "No barcode assigned."}</p>}{canEdit && <ProductStatusForm key={String(product.active)} id={id} active={product.active} />}</section>
    <section className="setup-card"><h2>Branch stock</h2>{!branches.length && <p>No branches are assigned to your account.</p>}<ul className="stock-list">{branches.map(b => { const stock = stockResult.data?.find(s => s.branch_id === b.id); return <li key={b.id}><span>{b.name}</span><strong>{stock?.quantity ?? 0} units{stock && stock.quantity <= stock.low_stock_threshold ? " · Low stock" : ""}</strong></li>; })}</ul>{canStock && product.active && <><h3>Adjust stock</h3><StockForm productId={id} branches={branches} initialRequestKey={randomUUID()} /></>}</section></div>
    <section className="setup-card"><h2>Variants</h2>
      {flash.saved && <p role="status" className="small-note">{flash.saved}</p>}{flash.error && <p role="alert" className="error">{flash.error}</p>}
      <p className="muted">Variants are separate products (own SKU, price and stock) that share a group, so each size or colour is tracked and sold on its own.</p>
      {product.variant_label && <p>This product: <strong>{product.variant_label}</strong></p>}
      {siblings.length > 0 && <ul className="stock-list">{siblings.map(v => <li key={v.id}><Link href={`/workspace/catalog/${v.id}`}>{v.name}</Link><strong>{v.variant_label} · {v.sku}</strong></li>)}</ul>}
      {canEdit && product.active && <form action={saveVariant} className="form-grid"><input type="hidden" name="productId" value={id} /><input type="hidden" name="remove" value="0" />
        <label>Label for this product<input name="label" maxLength={60} defaultValue={product.variant_label ?? ""} placeholder="e.g. Size M" /></label>
        {!product.variant_group_id && <><label>Group with product<select name="otherId" defaultValue=""><option value="">Choose a product</option>{others.map(o => <option key={o.id} value={o.id}>{o.name} ({o.sku})</option>)}</select></label>
        <label>Label for that product (if it has none)<input name="otherLabel" maxLength={60} placeholder="e.g. Size L" /></label></>}
        <button className="button secondary">Save variant</button></form>}
      {canEdit && product.variant_group_id && <form action={saveVariant}><input type="hidden" name="productId" value={id} /><input type="hidden" name="remove" value="1" /><input type="hidden" name="label" value="" /><input type="hidden" name="otherId" value="" /><input type="hidden" name="otherLabel" value="" /><button className="button secondary">Remove from variant group</button></form>}
    </section>
    {canReadHistory && <section className="setup-card"><h2>Recent stock movements</h2><p className="muted">Latest 25 adjustments across your accessible branches.</p><div className="table-wrap"><table><thead><tr><th>Time</th><th>Branch</th><th>Change</th><th>Balance</th><th>Reason</th></tr></thead><tbody>{movementResult.data?.map(m => <tr key={m.id}><td>{new Date(m.created_at).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} PKT</td><td>{branches.find(b => b.id === m.branch_id)?.name ?? "Branch"}</td><td>{m.quantity_delta > 0 ? "+" : ""}{m.quantity_delta}</td><td>{m.quantity_after}</td><td>{m.reason}</td></tr>)}</tbody></table>{!movementResult.data?.length && <p className="empty-state">No stock movements recorded.</p>}</div></section>}
  </main>;
}


