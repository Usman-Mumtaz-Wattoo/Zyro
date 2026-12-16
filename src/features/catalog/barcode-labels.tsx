"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { code39 } from "./code39";
import styles from "./barcode-labels.module.css";

type Product = { id: string; name: string; sku: string; barcode: string | null };

export function BarcodeLabels({ products }: { products: Product[] }) {
  const [selected, setSelected] = useState<string[]>([]);
  const [copies, setCopies] = useState(1);
  const labels = products.flatMap(product => {
    const value = product.barcode && code39(product.barcode) ? product.barcode : product.sku.toUpperCase();
    const pattern = code39(value);
    return pattern ? [{ ...product, value, pattern }] : [];
  });

  return <>
    <section className="setup-card no-print">
      <div className="header-actions">
        <button type="button" className="button secondary" disabled={!labels.length} onClick={() => setSelected(selected.length ? [] : labels.map(label => label.id))}>
          {selected.length ? "Clear selection" : "Select all on this page"}
        </button>
        <label>Copies per product <input type="number" min={1} max={20} value={copies} onChange={event => setCopies(Math.min(20, Math.max(1, Math.trunc(Number(event.target.value)) || 1)))} /></label>
        <button type="button" className="button" disabled={!selected.length} onClick={() => window.print()}><Printer size={16} /> Print {selected.length * copies || ""} stickers</button>
      </div>
      {products.length > labels.length && <p className="muted">Some products need a SKU of up to 24 Code 39 characters before labels can be printed.</p>}
      {!products.length && <p className="empty-state">No active products on this page.</p>}
      <ul className={styles.options}>{labels.map(label => <li key={label.id}><label className="checkbox">
        <input type="checkbox" checked={selected.includes(label.id)} onChange={event => setSelected(event.target.checked ? [...selected, label.id] : selected.filter(id => id !== label.id))} />
        {label.name} <span className="muted">{label.value}</span>
      </label></li>)}</ul>
    </section>
    <div className={styles.sheet} aria-label="Barcode stickers">
      {labels.filter(label => selected.includes(label.id)).flatMap(label => Array.from({ length: copies }, (_, index) =>
        <article className={styles.sticker} key={label.id + "-" + index}>
          <strong>{label.name}</strong>
          <svg role="img" aria-label={label.value} viewBox={"0 0 " + label.pattern.width + " 28"} preserveAspectRatio="none" shapeRendering="crispEdges">
            {label.pattern.bars.map(bar => <rect key={bar.x} x={bar.x} width={bar.width} height="28" />)}
          </svg>
          <small>{label.value}</small>
        </article>
      ))}
    </div>
  </>;
}
