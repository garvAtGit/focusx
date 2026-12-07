"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "react-qr-code";
import { Maximize2, Minimize2, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PrintableQrCard } from "./PrintableQrCard";

type DeskCode = {
  code: string;
  reader: string;
  expiresAtMs: number;
  serverNowMs: number;
  stepSeconds: number;
  libraryName: string;
};

/** What the FocusX app's scanner reads. The code alone works too, typed in the app. */
function qrPayload(c: DeskCode) {
  return `focusx://checkin?r=${encodeURIComponent(c.reader)}&c=${c.code}`;
}

export function CheckInCodeClient() {
  const [data, setData] = useState<DeskCode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [fullscreen, setFullscreen] = useState(false);
  // Server time minus this device's time, so a wrong PC clock cannot skew the countdown.
  const offset = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    try {
      const res = await fetch("/api/dashboard/check-in-code", { cache: "no-store" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
      const c = body as DeskCode;
      offset.current = c.serverNowMs - Date.now();
      setData(c);
      setError(null);
      // Fetch the next code just after this one rolls over.
      const wait = Math.max(500, c.expiresAtMs - c.serverNowMs + 300);
      timer.current = setTimeout(load, wait);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the code");
      timer.current = setTimeout(load, 5000);
    }
  }, []);

  useEffect(() => {
    load();
    const tick = setInterval(() => setNow(Date.now()), 250);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(tick);
      if (timer.current) clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [load]);

  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === box.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else box.current?.requestFullscreen().catch(() => {});
  };

  const serverNow = now + offset.current;
  const remainingMs = data ? data.expiresAtMs - serverNow : 0;
  // The server also accepts the previous code for one more step, so keep showing a
  // code briefly while a refresh is in flight; hide it once it can no longer work.
  const usable = data !== null && remainingMs > -(data.stepSeconds * 1000 - 3000);
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const fraction = data ? Math.min(1, Math.max(0, remainingMs / (data.stepSeconds * 1000))) : 0;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-heading font-semibold tracking-tight text-foreground">Check-in code</h1>
          <p className="text-muted-foreground mt-1">
            Keep this on a screen at the desk. Students scan the QR or type the code in the FocusX app. It changes every 30 seconds.
          </p>
        </div>
        <Button variant="outline" onClick={toggleFullscreen} className="shrink-0">
          {fullscreen ? <Minimize2 className="h-4 w-4 mr-2" /> : <Maximize2 className="h-4 w-4 mr-2" />}
          {fullscreen ? "Exit full screen" : "Full screen"}
        </Button>
      </div>

      <div
        ref={box}
        className="rounded-2xl border bg-white text-neutral-900 flex flex-col items-center justify-center gap-8 p-8 md:p-12 [&:fullscreen]:rounded-none [&:fullscreen]:border-0"
      >
        {data && (
          <p className="text-lg md:text-xl font-medium text-neutral-500 text-center">{data.libraryName}</p>
        )}

        {usable && data ? (
          <>
            <div className="bg-white p-3 rounded-xl">
              <QRCode value={qrPayload(data)} size={fullscreen ? 320 : 240} level="M" />
            </div>
            <div
              className="font-mono font-semibold tabular-nums tracking-[0.2em] text-6xl md:text-8xl"
              aria-live="polite"
              aria-label={`Check-in code ${data.code.split("").join(" ")}`}
            >
              {data.code.slice(0, 3)}&thinsp;{data.code.slice(3)}
            </div>
            <div className="w-full max-w-sm space-y-2">
              <div className="h-2 w-full rounded-full bg-neutral-200 overflow-hidden">
                <div
                  className="h-full bg-neutral-900 transition-[width] duration-200 ease-linear"
                  style={{ width: `${fraction * 100}%` }}
                />
              </div>
              <p className="text-center text-sm text-neutral-500 tabular-nums">New code in {seconds}s</p>
            </div>
          </>
        ) : (
          <div className="h-[360px] flex flex-col items-center justify-center gap-3 text-neutral-500">
            {error ? (
              <>
                <WifiOff className="h-8 w-8" />
                <p className="text-center">Can&apos;t reach FocusX. Retrying…</p>
                <p className="text-xs text-neutral-400">{error}</p>
              </>
            ) : (
              <p>Loading code…</p>
            )}
          </div>
        )}

        {error && usable && <p className="text-sm text-amber-600">Connection problem, retrying…</p>}
      </div>

      <p className="text-sm text-muted-foreground">
        Bluetooth check-in at the reader keeps working as before. This code is an extra way in for students whose
        Bluetooth is off or whose phone can&apos;t find the reader. Each code works once per student, and only for
        students with an active plan.
      </p>

      <PrintableQrCard />
    </div>
  );
}
