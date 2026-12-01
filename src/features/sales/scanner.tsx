"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { findScannedInvoice } from "./scan-actions";
type Detector = { detect(video: HTMLVideoElement): Promise<{ rawValue: string }[]> };
export function InvoiceScanner() {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");
  const [saleId, setSaleId] = useState<string>();
  const [busy, setBusy] = useState(false);
  function stop() { generation.current++; stream.current?.getTracks().forEach(track => track.stop()); stream.current = null; }
  useEffect(() => () => { generation.current++; stream.current?.getTracks().forEach(track => track.stop()); }, []);
  async function start() {
    stop();
    const run = generation.current;
    const Constructor = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!Constructor || !navigator.mediaDevices?.getUserMedia) { setMessage("Camera QR scanning is unavailable in this browser. Enter the invoice reference below."); return; }
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
      if (run !== generation.current) { media.getTracks().forEach(track => track.stop()); return; }
      stream.current = media;
      video.current!.srcObject = media;
      await video.current!.play();
      const detector = new Constructor({ formats: ["qr_code"] });
      setMessage("Point the camera at an invoice QR code.");
      while (run === generation.current && video.current) {
        const codes = await detector.detect(video.current);
        if (codes[0]) { setValue(codes[0].rawValue); setSaleId(undefined); setMessage("Code scanned. Search your records below; scanning does not verify it with FBR."); stop(); break; }
        await new Promise(resolve => setTimeout(resolve, 250));
      }
    } catch { stop(); setMessage("Camera access failed or QR detection is unsupported. Enter the reference below."); }
  }
  return <section className="setup-card form-stack">
    <video ref={video} muted playsInline style={{ width: "100%", maxWidth: 480 }} />
    <div><button className="button" type="button" onClick={() => void start()}>Scan QR code</button> <button className="button secondary" type="button" onClick={stop}>Stop camera</button></div>
    <label>Scanned code or invoice reference<input value={value} maxLength={4000} onChange={e => { setValue(e.target.value); setSaleId(undefined); }} /></label>
    <button className="button" disabled={busy || !value.trim()} onClick={async () => { setBusy(true); setSaleId(undefined); try { const result = await findScannedInvoice(value); setMessage(result.message); setSaleId(result.saleId); } catch { setMessage("Lookup failed. Try again."); } finally { setBusy(false); } }}>Find local invoice</button>
    <p role="status">{message}</p>
    {saleId && <Link href={"/workspace/sales/" + saleId}>Open saved invoice</Link>}
    <p>Local lookup is not FBR verification. For supported FBR POS invoices, use Tax Asaan → FBR POS → Verify Invoice.</p>
    <a href="https://www.fbr.gov.pk/pos-invoice-verification/163085/163142" target="_blank" rel="noreferrer">Official verification and SMS instructions</a>
  </section>;
}
