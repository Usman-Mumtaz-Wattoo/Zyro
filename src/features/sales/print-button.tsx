"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { issueReceiptShare } from "./share-receipt";

export function PrintButton({ nextSale = false, share }: { nextSale?: boolean; share?: { saleId: string; phone?: string | null; message: string } }) {
  const [format, setFormat] = useState("thermal");
  const [error, setError] = useState("");
  const [pending, startTransition] = useTransition();
  function sendReceipt() {
    if (!share) return;
    setError("");
    startTransition(async () => {
      try {
        const token = await issueReceiptShare(share.saleId);
        if (!token) { setError("Unable to create the receipt link. Try again."); return; }
        const receipt = new URL(`/receipt/${token}`, window.location.origin).href;
        const digits = share.phone?.replace(/\D/g, "") ?? "";
        const phone = /^03\d{9}$/.test(digits) ? `92${digits.slice(1)}` : /^923\d{9}$/.test(digits) ? digits : "";
        window.location.assign(`https://wa.me/${phone}?text=${encodeURIComponent(`${share.message}\n${receipt}`)}`);
      } catch { setError("Unable to share the receipt. Try again."); }
    });
  }
  return <div className="no-print invoice-actions">
    <style>{'@media print { @page { size: '+(format === "a4" ? "A4" : "auto")+'; margin: '+(format === "a4" ? "12mm" : "3mm")+'; } .receipt { width: '+(format === "a4" ? "100%" : "74mm")+' !important; max-width: 100% !important; } }'}</style>
    <label>Print format<select value={format} onChange={e => setFormat(e.target.value)}><option value="thermal">80mm thermal receipt</option><option value="a4">A4 invoice</option></select></label>
    <div className="invoice-action-buttons"><button type="button" className="button" onClick={() => window.print()}>PRINT BILL</button>
    {share && <button type="button" className="button whatsapp-receipt" disabled={pending} onClick={sendReceipt}>{pending ? "Preparing receipt…" : "Send on WhatsApp"}</button>}
    {nextSale && <Link className="button secondary" href="/workspace/pos">NEXT SALE</Link>}</div>
    {error && <p className="error" role="alert">{error}</p>}
  </div>;
}
