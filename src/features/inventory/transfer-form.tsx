"use client";
import { useActionState, useState } from "react";
import { transferStock } from "./transfer-actions";
import { InventoryProductSearch } from "./product-search-form";
import type { InventoryProduct } from "./product-search";

type Branch = { id: string; name: string };
type Product = { id: string; name: string; sku: string };

export function TransferForm({ branches, products }: { branches: Branch[]; products: Product[] }) {
  const [session, setSession] = useState(0);
  return <TransferSession key={session} branches={branches} products={products} onNext={() => setSession(current => current + 1)} />;
}

function TransferSession({ branches, products, onNext }: { branches: Branch[]; products: Product[]; onNext: () => void }) {
  const [state, action, pending] = useActionState(transferStock, {});
  const [requestKey] = useState(() => crypto.randomUUID());
  const [source, setSource] = useState(branches[0]?.id ?? "");
  const [destination, setDestination] = useState(branches[1]?.id ?? "");
  const [productId, setProductId] = useState(products[0]?.id ?? "");
  const [searchedProducts, setSearchedProducts] = useState<Product[]>([]);
  const catalog = [...new Map([...searchedProducts, ...products].map(product => [product.id, product])).values()];
  function selectSearchResult(product: InventoryProduct) {
    setSearchedProducts(current => [product, ...current.filter(item => item.id !== product.id)]);
    setProductId(product.id);
  }
  if (state.message) return <div className="form-stack"><p className="notice" role="status">{state.message}</p><button className="button secondary" type="button" onClick={onNext}>Start another transfer</button></div>;
  return <form action={action} className="form-stack">
    <input type="hidden" name="requestKey" value={requestKey} />
    <label>Move stock from<select name="sourceBranchId" value={source} onChange={e => setSource(e.target.value)} required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>Move stock to<select name="destinationBranchId" value={destination} onChange={e => setDestination(e.target.value)} required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <InventoryProductSearch onSelect={selectSearchResult} /><label>Product<select name="productId" value={productId} onChange={event => setProductId(event.target.value)} required>{catalog.map(p => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label>
    <label>Quantity<input name="quantity" placeholder="e.g. 12" type="number" min={1} max={1_000_000_000} step={1} required /></label>
    <label>Reason<input name="reason" minLength={3} maxLength={240} required placeholder="For example, replenishing the downtown branch" /></label>
    {state.error && <p className="error" role="alert">{state.error}</p>}
    <button className="button" disabled={pending || branches.length < 2 || catalog.length === 0 || source === destination}>Transfer stock</button>
    {source === destination && <p className="muted">Choose different source and destination branches.</p>}
  </form>;
}
