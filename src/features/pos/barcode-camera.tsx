"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";

type Detector = new () => { detect(input: HTMLVideoElement): Promise<{ rawValue: string }[]> };

export function BarcodeCamera({ onScan, onClose }: { onScan: (value: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  const scanResult = useEffectEvent(onScan);
  useEffect(() => { dialog.current?.showModal(); }, []);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let stream: MediaStream | undefined;
    async function start() {
      const BarcodeDetector = (window as Window & { BarcodeDetector?: Detector }).BarcodeDetector;
      if (!BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera barcode scanning is unavailable in this browser. Enter the barcode in product search.");
        return;
      }
      const element = video.current;
      if (!element) return;
      try {
        const scanner = new BarcodeDetector();
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        if (stopped) { stream.getTracks().forEach(track => track.stop()); return; }
        element.srcObject = stream;
        await element.play();
        async function scan() {
          if (stopped) return;
          try {
            const code = (await scanner.detect(element!))[0]?.rawValue;
            if (code && !stopped) { scanResult(code); return; }
          } catch { /* Continue while the video frame becomes available. */ }
          if (!stopped) timer = setTimeout(scan, 150);
        }
        void scan();
      } catch { if (!stopped) setError("Camera could not be opened. Check camera permission and try again."); }
    }
    void start();
    return () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach(track => track.stop()); };
  }, []);
  return <dialog className="setup-card pos-camera" ref={dialog} onCancel={onClose} aria-label="Scan product barcode">
    <h2>Scan product barcode</h2>
    {error ? <p role="alert">{error}</p> : <video ref={video} muted playsInline aria-label="Camera preview" />}
    <button type="button" className="button secondary" onClick={onClose}>Close camera</button>
  </dialog>;
}
