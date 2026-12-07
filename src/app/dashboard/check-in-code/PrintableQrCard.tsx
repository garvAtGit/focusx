"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";
import { Printer, RefreshCw } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { posterHtml } from "./poster-html";

type Poster = { url: string; libraryName: string };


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
    w.document.write(posterHtml(poster.libraryName, svg, window.location.origin));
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
