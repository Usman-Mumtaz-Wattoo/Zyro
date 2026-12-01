"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { saveProduct, createCategory, renameCategory, setProductActive, adjustStock } from "./actions";

export type ProductInput = { id: string; name: string; sku: string; barcode: string; categoryId: string; taxClassification: "goods" | "service" | "exempt"; price: string; cost: string };
export function ProductForm({ product, categories, branches = [] }: { branches?: { id: string; name: string }[]; product?: ProductInput; categories: { id: string; name: string }[] }) {
  const [state, action, pending] = useActionState(saveProduct, {});
  return <form action={action} className="form-stack">
    <input type="hidden" name="productId" value={product?.id ?? ""} />
    <label>Product name<input name="name" placeholder="e.g. Sparkling water" defaultValue={product?.name} required maxLength={160} /></label>
    <div className="form-columns"><label>SKU<input name="sku" placeholder="e.g. DRK-330" defaultValue={product?.sku} required maxLength={80} /></label><label>Barcode (optional)<input name="barcode" placeholder="e.g. 4006381333931" defaultValue={product?.barcode} maxLength={80} /></label></div>
    <label>Category<select name="categoryId" defaultValue={product?.categoryId ?? ""}><option value="">Uncategorized</option>{categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>Tax classification<select name="taxClassification" defaultValue={product?.taxClassification ?? "goods"}><option value="goods">Goods — eligible for FBR tax</option><option value="service">Services — eligible for PRA tax</option><option value="exempt">Tax exempt</option></select></label>
    <div className="form-columns"><label>Selling price (PKR)<input name="price" inputMode="decimal" defaultValue={product?.price} required pattern="[0-9]{1,10}(\.[0-9]{1,2})?" placeholder="0.00" /></label><label>Cost price (PKR)<input name="cost" inputMode="decimal" defaultValue={product?.cost} required pattern="[0-9]{1,10}(\.[0-9]{1,2})?" placeholder="0.00" /></label></div>
    {!product && branches.length > 0 && <fieldset className="form-stack"><legend>Stock already received</legend>
      <label>Branch<select name="openingBranch" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
      <label>Quantity on hand<input name="openingQuantity" type="number" min="0" max="1000000000" step="1" defaultValue="0" required /></label>
      <label>Stock source / reason<input name="stockReason" defaultValue="Opening stock" minLength={3} maxLength={240} required /></label>
      <p className="small-note">Enter units physically received, including manual purchases. Orders still awaiting delivery belong in Purchasing and become stock when received.</p>
    </fieldset>}
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message} {state.savedId && <Link href={`/workspace/catalog/${state.savedId}`}>Open product and stock →</Link>}</p>}
    <button className="button" disabled={pending || (!product && !!state.savedId)}>{pending ? "Saving…" : "Save product"}</button>
  </form>;
}

export function CategoryForm() {
  const [state, action, pending] = useActionState(createCategory, {});
  return <form action={action} className="form-stack"><label>New category name<input name="name" placeholder="e.g. Beverages" required maxLength={80} /></label>{state.error && <p role="alert" className="error">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}<button className="button" disabled={pending}>Add category</button></form>;
}

export function RenameCategoryForm({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(renameCategory, {});
  return <form action={action} className="form-stack">
    <input type="hidden" name="categoryId" value={id} />
    <label>Category name<input name="name" placeholder="e.g. Beverages" defaultValue={name} required minLength={1} maxLength={80} /></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}
    {state.message && <p role="status" className="notice">{state.message}</p>}
    <button className="button" disabled={pending}>{pending ? "Saving..." : "Save category name"}</button>
  </form>;
}

export function ProductStatusForm({ id, active }: { id: string; active: boolean }) {
  const [state, action, pending] = useActionState(setProductActive, {});
  return <form action={action} className="form-stack"><input type="hidden" name="productId" value={id} /><input type="hidden" name="active" value={String(!active)} /><label className="checkbox"><input type="checkbox" name="confirmed" required />{active ? "Archive this product and keep its history." : "Restore this product to the active catalog."}</label>{state.error && <p role="alert" className="error">{state.error}</p>}{state.message && <p role="status">{state.message}</p>}<button className="button secondary" disabled={pending}>{active ? "Archive product" : "Restore product"}</button></form>;
}

function AdjustmentForm({ productId, branches, requestKey, onNext }: { productId: string; branches: { id: string; name: string }[]; requestKey: string; onNext: () => void }) {
  const [state, action, pending] = useActionState(adjustStock, {});
  // Keep a request key fixed across failures/retries. A new key is issued only
  // when the user explicitly starts another successful adjustment.
  return <form action={action} className="form-stack">
    <input type="hidden" name="productId" value={productId} /><input type="hidden" name="requestKey" value={requestKey} />
    <label>Branch<select name="branchId" required>{branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
    <label>Quantity change<input name="delta" required inputMode="text" placeholder="10 to add, -2 to remove" /></label>
    <label>Reason<input name="reason" required minLength={3} maxLength={240} placeholder="Opening stock, damaged items, stock count…" /></label>
    {state.error && <p role="alert" className="error">{state.error}</p>}{state.message && <p role="status" className="notice">{state.message}</p>}
    {state.savedId ? <button className="button secondary" type="button" onClick={onNext}>Start another adjustment</button> : <button className="button" disabled={pending || !branches.length}>{pending ? "Recording…" : "Record stock adjustment"}</button>}
  </form>;
}
export function StockForm({ productId, branches, initialRequestKey }: { productId: string; branches: { id: string; name: string }[]; initialRequestKey: string }) {
  const [key, setKey] = useState(initialRequestKey);
  return <AdjustmentForm key={key} productId={productId} branches={branches} requestKey={key} onNext={() => setKey(crypto.randomUUID())} />;
}


