"use client";
import { useActionState, useState } from "react";
import { saveSupplier, createPurchase, receivePurchase } from "./actions";
import { parseMoney } from "@/lib/money/calculate";
import { InventoryProductSearch } from "@/features/inventory/product-search-form";
import type { InventoryProduct } from "@/features/inventory/product-search";

export function SupplierForm() {
  const [state, action, pending] = useActionState(saveSupplier, {});
  return <form action={action} className="form-stack">
    <label>Supplier name<input name="name" placeholder="e.g. Crescent Wholesale" required minLength={2} maxLength={160} /></label>
    <label>Phone<input name="phone" placeholder="+92 300 1234567" maxLength={32} /></label>
    <label>Email<input name="email" placeholder="orders@example.com" type="email" maxLength={254} /></label>
    <label>Address<input name="address" placeholder="Street, area and city" maxLength={240} /></label>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    {state.message && <p className="notice" role="status">{state.message}</p>}
    <button className="button" disabled={pending}>Save supplier</button>
  </form>;
}

type Product = { id: string; name: string; sku: string; cost_price_minor: number | null };
type PurchaseProps = { branches: { id: string; name: string }[]; suppliers: { id: string; name: string }[]; products: Product[] };
type PurchaseLine = { productId: string; quantity: number; unitCostMinor: string; cost: string };

export function PurchaseForm(props: PurchaseProps) {
  const [session, setSession] = useState(0);
  return <PurchaseSession key={session} {...props} onNext={() => setSession(current => current + 1)} />;
}

function PurchaseSession({ branches, suppliers, products, onNext }: PurchaseProps & { onNext: () => void }) {
  const [state, action, pending] = useActionState(createPurchase, {});
  const [key] = useState(() => crypto.randomUUID());
  const [branch, setBranch] = useState(branches[0]?.id ?? "");
  const [supplier, setSupplier] = useState(suppliers[0]?.id ?? "");
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [searchedProducts, setSearchedProducts] = useState<Product[]>([]);
  const [reference, setReference] = useState("");
  const catalog = [...new Map([...searchedProducts, ...products].map(product => [product.id, product])).values()];

  function add(product: Product) {
    const cost = ((product.cost_price_minor ?? 0) / 100).toFixed(2);
    setLines(current => [...current, { productId: product.id, quantity: 1, unitCostMinor: String(product.cost_price_minor ?? 0), cost }]);
  }
  function costChange(index: number, cost: string) {
    let unitCostMinor = "";
    try { unitCostMinor = parseMoney(cost).toString(); } catch { /* Keep invalid input visible for correction. */ }
    setLines(current => current.map((line, i) => i === index ? { ...line, cost, unitCostMinor } : line));
  }

  function selectProduct(index: number, productId: string) {
    const product = catalog.find(item => item.id === productId);
    if (!product) return;
    const cost = ((product.cost_price_minor ?? 0) / 100).toFixed(2);
    setLines(current => current.map((line, i) => i === index
      ? { ...line, productId, cost, unitCostMinor: String(product.cost_price_minor ?? 0) }
      : line));
  }

  if (state.message) return <div className="form-stack"><p className="notice" role="status">{state.message}</p><button className="button secondary" type="button" onClick={onNext}>Start another draft</button></div>;
  return <form action={action} className="form-stack">
    <input type="hidden" name="branchId" value={branch} />
    <input type="hidden" name="supplierId" value={supplier} />
    <input type="hidden" name="key" value={key} />
    <input type="hidden" name="reference" value={reference} />
    <input type="hidden" name="items" value={JSON.stringify(lines.map(line => ({ productId: line.productId, quantity: line.quantity, unitCostMinor: line.unitCostMinor })))} />
    <label>Branch<select value={branch} onChange={event => setBranch(event.target.value)}>{branches.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
<label>Supplier<select value={supplier} onChange={event => setSupplier(event.target.value)}>{suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label>Supplier invoice reference (optional)<input placeholder="e.g. INV-1048" maxLength={120} value={reference} onChange={event => setReference(event.target.value)} /></label>
    <InventoryProductSearch onSelect={(product: InventoryProduct) => {
      setSearchedProducts(current => [product, ...current.filter(item => item.id !== product.id)]);
      add(product);
    }} />
    {lines.map((line, index) => <div className="purchase-line" key={index}>
      <label>Product<select aria-label="Product" value={line.productId} onChange={event => selectProduct(index, event.target.value)}>{catalog.map(item => <option key={item.id} value={item.id}>{item.name} · {item.sku}</option>)}</select></label>
      <label>Quantity received / ordered<input aria-label="Quantity" type="number" min={1} value={line.quantity} onChange={event => setLines(current => current.map((item, i) => i === index ? { ...item, quantity: Number(event.target.value) } : item))} /></label>
      <label>Unit cost (PKR)<input aria-label="Unit cost in PKR" inputMode="decimal" placeholder="0.00" value={line.cost} onChange={event => costChange(index, event.target.value)} /></label>
      <button type="button" className="line-remove" aria-label={`Remove product line ${index + 1}`} onClick={() => setLines(current => current.filter((_, i) => i !== index))}>Remove line</button>
    </div>)}
    <button className="button secondary" type="button" onClick={() => add(catalog[0])} disabled={!catalog.length}>Add product line</button>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    <button className="button" disabled={pending || !branch || !supplier || !lines.length || lines.some(line => !line.unitCostMinor)}>{pending ? "Saving..." : "Save draft order"}</button>
  </form>;
}

export function ReceiveButton({ branchId, orderId }: { branchId: string; orderId: string }) {
  const [state, action, pending] = useActionState(receivePurchase, {});
  const [key] = useState(() => crypto.randomUUID());
  return <form action={action} className="form-stack">
    <input type="hidden" name="branchId" value={branchId} />
    <input type="hidden" name="orderId" value={orderId} />
    <input type="hidden" name="key" value={key} />
    {state.error && <p className="error" role="alert">{state.error}</p>}
    {state.message && <p className="notice" role="status">{state.message}</p>}
    <button className="button secondary" disabled={pending || !!state.message}>{pending ? "Receiving..." : "Receive into stock"}</button>
  </form>;
}


