"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";
import { Printer, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";

type Poster = { url: string; libraryName: string };

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * A fixed QR the library prints and sticks up, for desks without a screen. Students scan
 * it in the FocusX app to check in, and again to check out. It never changes until
 * someone presses Replace QR, which makes every printed copy stop working.
 */
export function PrintableQrCard() {
  const [poster, setPoster] = useState<Poster | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const qrBox = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard/check-in-code/poster", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      setPoster(body as Poster);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the QR");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const print = () => {
    const svg = qrBox.current?.querySelector("svg")?.outerHTML;
    if (!poster || !svg) return;
    const w = window.open("", "_blank", "width=800,height=1000");
    if (!w) {
      toast.error("Allow pop-ups for this site to print the QR.");
      return;
    }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Check-in QR - ${esc(poster.libraryName)}</title>
<style>
  @page { size: A4; margin: 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; color: #111; text-align: center; }
  .wrap { display: flex; flex-direction: column; align-items: center; gap: 10mm; padding-top: 10mm; }
  h1 { font-size: 34pt; margin: 0; }
  h2 { font-size: 20pt; font-weight: 500; margin: 0; color: #444; }
  .qr { width: 120mm; height: 120mm; padding: 6mm; border: 1px solid #ddd; border-radius: 6mm; }
  .qr svg { width: 100%; height: 100%; }
  ol { text-align: left; font-size: 15pt; line-height: 1.6; margin: 0; padding-left: 8mm; }
  .foot { font-size: 11pt; color: #666; }
</style></head><body><div class="wrap">
  <h1>Check in / Check out</h1>
  <h2>${esc(poster.libraryName)}</h2>
  <div class="qr">${svg}</div>
  <ol>
    <li>Open the FocusX app and tap <b>Check in with code</b>.</li>
    <li>Scan this QR when you arrive, and again when you leave.</li>
  </ol>
  <p class="foot">No app? Scan with your phone camera to get it. Only students with an active plan can check in.</p>
</div><script>window.onload = function () { window.focus(); window.print(); };</script></body></html>`);
    w.document.close();
  };

  const replace = async () => {
    if (!window.confirm("Replace the printed QR? Every copy you've already printed will stop working right away, so print and put up the new one.")) return;
    setReplacing(true);
    try {
      const res = await fetch("/api/dashboard/check-in-code/poster", { method: "POST", cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      setPoster(body as Poster);
      toast.success("New QR ready. Print it and replace the old one.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not replace the QR");
    } finally {
      setReplacing(false);
    }
  };

  return (
    <div className="rounded-2xl border bg-card p-6 md:p-8 flex flex-col md:flex-row gap-6 md:items-center">
      <div ref={qrBox} className="bg-white p-3 rounded-xl border self-center shrink-0">
        {poster ? (
          <QRCode value={poster.url} size={168} level="M" />
        ) : (
          <div className="h-[168px] w-[168px] flex items-center justify-center text-xs text-neutral-400 text-center px-2">
            {error ?? "Loading…"}
          </div>
        )}
      </div>
      <div className="space-y-3 min-w-0">
        <h2 className="text-xl font-semibold text-foreground">Printed QR</h2>
        <p className="text-sm text-muted-foreground">
          No screen at the desk? Print this QR and stick it up. Students scan it in the FocusX app when they arrive and
          again when they leave. It doesn&apos;t change, so there&apos;s nothing to keep on screen.
        </p>
        <p className="text-sm text-muted-foreground">
          Anyone with a photo of it can scan it. If it gets shared, press Replace QR: old copies stop working at once.
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          <Button onClick={print} disabled={!poster}>
            <Printer className="h-4 w-4 mr-2" /> Print QR
          </Button>
          <Button variant="outline" onClick={() => void replace()} disabled={!poster || replacing}>
            <RefreshCw className={`h-4 w-4 mr-2 ${replacing ? "animate-spin" : ""}`} /> Replace QR
          </Button>
          {error && poster === null && (
            <Button variant="ghost" onClick={() => void load()}>Try again</Button>
          )}
        </div>
      </div>
    </div>
  );
}
