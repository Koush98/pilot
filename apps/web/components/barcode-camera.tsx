"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";

export function BarcodeCamera({ onDetected, onClose }: { onDetected: (value: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const onDetectedRef = useRef(onDetected);
  const onCloseRef = useRef(onClose);
  const [error, setError] = useState("");
  useEffect(() => { onDetectedRef.current = onDetected; }, [onDetected]);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);
  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    let found = false;
    async function start() {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        setError("Camera scanning needs HTTPS and a browser with camera support. You can enter the barcode instead.");
        return;
      }
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (cancelled || !video.current) return;
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromConstraints({ video: { facingMode: { ideal: "environment" } }, audio: false }, video.current, result => {
          if (result && !found && !cancelled) {
            found = true;
            onDetectedRef.current(result.getText());
          }
        });
        stop = () => controls.stop();
        if (cancelled) stop();
      } catch {
        if (!cancelled) setError("Camera could not start. Check camera permission or enter the barcode instead.");
      }
    }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") onCloseRef.current(); };
    document.addEventListener("keydown", onKeyDown);
    void start();
    return () => { cancelled = true; stop?.(); document.removeEventListener("keydown", onKeyDown); };
  }, []);
  return <div className="barcode-camera-overlay"><section className="barcode-camera-dialog" role="dialog" aria-modal="true" aria-label="Scan barcode with camera">
    <header><div><strong>Scan barcode</strong><small>Point your camera at the barcode.</small></div><button type="button" aria-label="Close camera scanner" onClick={onClose} autoFocus><X size={20}/></button></header>
    {error ? <p role="alert">{error}</p> : <video ref={video} muted playsInline aria-label="Camera barcode preview"/>}
    <button type="button" className="secondary-link" onClick={onClose}>Close</button>
  </section></div>;
}
