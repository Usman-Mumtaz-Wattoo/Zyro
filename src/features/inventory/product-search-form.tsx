"use client";
import { useState } from "react";
import { lookupInventoryProducts, type InventoryProduct } from "./product-search";

export function InventoryProductSearch({ onSelect }: { onSelect: (product: InventoryProduct) => void }) {
  const [matches, setMatches] = useState<InventoryProduct[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [pending, setPending] = useState(false);

  async function search() {
    const term = query.trim();
    if (!term || pending) return;
    setPending(true);
    setStatus("");
    try {
      const products = await lookupInventoryProducts(term);
      setMatches(products);
      setStatus(products.length ? `Found ${products.length} matching product${products.length === 1 ? "" : "s"}.` : "No products match this search.");
    } catch {
      setMatches([]);
      setStatus("Product search failed. Try again.");
    } finally {
      setPending(false);
    }
  }

  return <div className="inventory-product-search">
    <label>Find a product<input value={query} onChange={event => { setQuery(event.target.value); setMatches([]); setStatus(""); }} disabled={pending} onKeyDown={event => {
      if (event.key === "Enter") { event.preventDefault(); void search(); }
    }} maxLength={80} placeholder="Search name, SKU or barcode." /></label>
    <button type="button" className="button secondary" onClick={() => void search()} disabled={pending || !query.trim()}>{pending ? "Searching..." : "Search entire catalog"}</button>
    {matches.length > 0 && <ul className="lookup-results" aria-label="Matching products">{matches.map(product =>
      <li key={product.id}><button type="button" onClick={() => {
        onSelect(product);
        setMatches([]);
        setQuery("");
        setStatus(`Selected ${product.name} (${product.sku}).`);
      }}><strong>{product.name}</strong><span>{product.sku}</span></button></li>
    )}</ul>}
    {status && <p className="small-note" role="status">{status}</p>}
  </div>;
}
