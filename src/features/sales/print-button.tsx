"use client";
import { useState } from "react";
import Link from "next/link";
export function PrintButton({ nextSale = false }: { nextSale?: boolean }) {
  const [format, setFormat] = useState("thermal");
  return <div className="no-print invoice-actions">
    <style>{'@media print { @page { size: '+(format === "a4" ? "A4" : "auto")+'; margin: '+(format === "a4" ? "12mm" : "3mm")+'; } .receipt { width: '+(format === "a4" ? "100%" : "74mm")+' !important; max-width: 100% !important; } }'}</style>
    <label>Print format<select value={format} onChange={e => setFormat(e.target.value)}><option value="thermal">80mm thermal receipt</option><option value="a4">A4 invoice</option></select></label>
    <div className="invoice-action-buttons"><button type="button" className="button" onClick={() => window.print()}>PRINT BILL</button>
    {nextSale && <Link className="button secondary" href="/workspace/pos">NEXT SALE</Link>}</div>
  </div>;
}
