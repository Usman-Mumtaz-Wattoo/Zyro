"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";

function cameraError(error: unknown) {
  switch (error instanceof DOMException ? error.name : "") {
    case "NotAllowedError":
      return "Camera access was denied. Allow camera access for ZYRO in your browser and reopen the scanner.";
    case "NotFoundError":
      return "No camera was found. Connect a camera or enter the barcode in product search.";
    case "NotReadableError":
      return "The camera could not start. Close other apps using it and reopen the scanner.";
    default:
      return "Unable to start barcode scanning. Reopen the scanner or enter the barcode in product search.";
  }
}

export function BarcodeCamera({ onScan, onClose }: { onScan: (value: string) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [status, setStatus] = useState<"starting" | "scanning">("starting");
  const [error, setError] = useState("");
  const scanResult = useEffectEvent(onScan);

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  useEffect(() => {
    const preview = video.current;
    if (!preview) return;
    let stopped = false;
    let controls: IScannerControls | undefined;
    let stream: MediaStream | undefined;

    function stop() {
      stopped = true;
      controls?.stop();
      stream?.getTracks().forEach(track => track.stop());
    }

    async function start(previewElement: HTMLVideoElement) {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera access requires HTTPS and a browser with camera support.");
        return;
      }
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        if (stopped) return;
        const hints = new Map([
          [DecodeHintType.POSSIBLE_FORMATS, [
            BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E,
            BarcodeFormat.CODE_39, BarcodeFormat.CODE_128, BarcodeFormat.ITF, BarcodeFormat.CODABAR,
          ]],
        ]);
        const scanner = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 180 });
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
        if (stopped) { stop(); return; }
        controls = await scanner.decodeFromStream(stream, previewElement, (result, _error, activeControls) => {
          const code = result?.getText().trim();
          if (!code || stopped) return;
          controls = activeControls;
          stop();
          scanResult(code);
        });
        if (stopped) { stop(); return; }
        setStatus("scanning");
      } catch (failure) {
        if (stopped) return;
        stop();
        setError(cameraError(failure));
      }
    }

    void start(preview);
    return stop;
  }, []);

  return <dialog className="setup-card pos-camera" ref={dialog} onCancel={onClose} aria-label="Scan product barcode">
    <h2>Scan product barcode</h2>
    <video ref={video} muted playsInline hidden={Boolean(error)} aria-label="Camera preview" />
    {error ? <p role="alert">{error}</p> : <p className="muted" role="status">
      {status === "starting" ? "Starting camera…" : "Hold the whole barcode in view until it comes into focus."}
    </p>}
    <button type="button" className="button secondary" onClick={onClose}>Close camera</button>
  </dialog>;
}
