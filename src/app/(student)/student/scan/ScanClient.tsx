"use client";

import Link from "next/link"
import { useRef, useState } from "react";
import { Scanner, type IScannerError } from "@yudiel/react-qr-scanner";
import { CheckCircle2, Loader2, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkinErrorText, parseCheckinQr, type CheckinQr } from "@/lib/checkin-qr";

type Library = { id: string; name: string };
type Result = { status: "CHECK_IN" | "CHECK_OUT"; repeated: boolean };

// Preferences only: the scanner's own default minimum size makes some cameras refuse to start.
// One constant object, so a re-render never restarts the camera.
const CAMERA: MediaTrackConstraints = { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } };

function cameraErrorText(kind: IScannerError["kind"]): string {
  switch (kind) {
    case "permission-denied":
    case "security":
      return "Camera access is off. Allow the camera for focusx.in in your browser settings, or type the code below.";
    case "no-camera":
      return "No camera found on this device. Type the code below instead.";
    case "in-use":
      return "Another app is using the camera. Close it and try again, or type the code below.";
    case "unsupported":
    case "insecure-context":
      return "This browser can’t use the camera. Open focusx.in in Chrome or Safari, or type the code below.";
    default:
      return "The camera didn’t start. Try again, or type the code below.";
  }
}

export function ScanClient({ linked, libraries }: { linked: CheckinQr | null; libraries: Library[] }) {
  // A QR opened from the phone's camera waits for a tap: a page load or refresh must never change attendance.
  const [confirm, setConfirm] = useState(linked);
  const [cameraError, setCameraError] = useState("");
  const [cameraKey, setCameraKey] = useState(0);
  const [libraryId, setLibraryId] = useState(libraries[0]?.id ?? "");
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [hint, setHint] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  // Refs, not state: the camera can report the same QR again before a re-render.
  const busy = useRef(false);
  const refused = useRef("");

  const submit = async (qr: CheckinQr, raw = "") => {
    if (busy.current) return;
    busy.current = true;
    setSending(true);
    setError("");
    setHint("");
    try {
      const res = await fetch("/api/student/qr-checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(qr),
      });
      if (res.status === 401) {
        window.location.href = `/login?returnUrl=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return; // stay busy while the page changes
      }
      const body = await res.json().catch(() => null);
      if (res.ok && body?.ok) {
        navigator.vibrate?.(100);
        setResult({ status: body.status === "CHECK_OUT" ? "CHECK_OUT" : "CHECK_IN", repeated: body.repeated === true });
        return; // stay busy: one scan, one check-in
      }
      refused.current = raw;
      setError(checkinErrorText(res.status, body));
    } catch {
      refused.current = raw;
      setError("No connection. Check your internet and try again.");
    }
    busy.current = false;
    setSending(false);
  };

  const onScan = (codes: { rawValue: string }[]) => {
    if (busy.current) return;
    for (const { rawValue } of codes) {
      const qr = parseCheckinQr(rawValue);
      if (!qr) continue;
      // A refused QR is not sent again on every frame (wrong codes lock the student out).
      // The next desk code is a different QR, so it goes through by itself.
      if (rawValue === refused.current) return;
      void submit(qr, rawValue);
      return;
    }
    if (codes.length) setHint("That isn’t a FocusX check-in QR. Scan the one at your library’s desk.");
  };

  const scanAgain = () => {
    refused.current = "";
    setError("");
  };

  if (result) {
    const isIn = result.status === "CHECK_IN";
    return (
      <div role="status" className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-5 py-16 text-center">
        {isIn ? <CheckCircle2 className="h-16 w-16 text-success" aria-hidden /> : <LogOut className="h-14 w-14 text-primary" aria-hidden />}
        <h1 className="mt-5 text-2xl font-semibold text-foreground">
          {result.repeated ? (isIn ? "You’re checked in" : "You’re checked out") : isIn ? "Checked in" : "Checked out"}
        </h1>
        <p className="mt-2 text-muted-foreground">
          {result.repeated ? "Already done a moment ago, nothing changed." : isIn ? "Your session has started." : "Have a great day!"}
        </p>
        {/* Full page load, so the dashboard shows the new state. */}
        <Button className="mt-8 h-12 w-full rounded-xl text-base" onClick={() => window.location.assign("/student/dashboard")}>
          Go to my dashboard
        </Button>
      </div>
    );
  }

  const alert = error && (
    <p role="alert" className="rounded-xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">{error}</p>
  );

  if (confirm) {
    return (
      <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 px-5 py-16 text-center">
        <h1 className="text-2xl font-semibold text-foreground">Check in or out</h1>
        <p className="text-muted-foreground">
          If you’re outside, this checks you in. If you’re already inside, it checks you out.
        </p>
        {alert}
        <Button className="h-12 w-full rounded-xl text-base" disabled={sending} onClick={() => void submit(confirm)}>
          {sending ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Sending" /> : "Confirm"}
        </Button>
        <Button variant="ghost" className="h-11 w-full rounded-xl" disabled={sending} onClick={() => { setError(""); setConfirm(null); }}>
          Scan a QR instead
        </Button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-5 px-5 py-8">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Scan to check in or out</h1>
        <p className="mt-1 text-muted-foreground">Point your camera at the QR at your library’s desk.</p>
      </div>

      <div className="relative aspect-square w-full overflow-hidden rounded-2xl bg-slate-900">
        {cameraError ? (
          <div className="flex h-full flex-col items-center justify-center gap-4 px-6 text-center text-white">
            <p>{cameraError}</p>
            <Button variant="secondary" className="h-11 rounded-xl px-5" onClick={() => { setCameraError(""); setCameraKey((k) => k + 1); }}>
              Try camera again
            </Button>
          </div>
        ) : (
          <Scanner
            key={cameraKey}
            onScan={onScan}
            onError={(e) => { if (e.kind !== "aborted") setCameraError(cameraErrorText(e.kind)); }}
            constraints={CAMERA}
            formats={["qr_code"]}
            allowMultiple
            scanDelay={500}
            startTimeoutMs={10000}
            sound={false}
            components={{ finder: true, torch: true }}
            styles={{ container: { width: "100%", height: "100%" }, video: { objectFit: "cover" } }}
          />
        )}
        {sending && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/60 text-white">
            <Loader2 className="h-9 w-9 animate-spin" aria-label="Sending" />
          </div>
        )}
      </div>

      {alert}
      {error && !cameraError && <Button variant="outline" className="h-11 rounded-xl" onClick={scanAgain}>Scan again</Button>}
      {!error && hint && <p role="status" className="text-sm text-muted-foreground">{hint}</p>}

      {libraries.length > 0 ? (
        <form
          className="flex flex-col gap-3 border-t border-border pt-5"
          onSubmit={(e) => {
            e.preventDefault();
            if (libraryId && code.length === 6) void submit({ reader: `desk:${libraryId}`, code });
          }}
        >
          <label htmlFor="desk-code" className="font-medium text-foreground">Or type the 6-digit code on the desk screen</label>
          {libraries.length > 1 && (
            <select
              aria-label="Library"
              value={libraryId}
              onChange={(e) => setLibraryId(e.target.value)}
              className="h-12 rounded-xl border border-border bg-background px-3 text-base text-foreground"
            >
              {libraries.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
            </select>
          )}
          <div className="flex gap-3">
            <input
              id="desk-code"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric"
              autoComplete="off"
              placeholder="000000"
              className="h-12 min-w-0 flex-1 rounded-xl border border-border bg-background px-4 text-lg tracking-[0.3em] text-foreground placeholder:text-muted-foreground/50"
            />
            <Button type="submit" className="h-12 rounded-xl px-6 text-base" disabled={sending || code.length !== 6}>Submit</Button>
          </div>
        </form>
      ) : (
        <p className="border-t border-border pt-5 text-sm text-muted-foreground">
          You don’t have an active plan yet, so check-in won’t work. <Link href="/libraries" className="font-medium text-primary underline">Find a library</Link>
        </p>
      )}
    </div>
  );
}
