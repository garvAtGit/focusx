/**
 * The two QR codes a library shows for check-in. Same rules as the app (src/app/checkin.tsx there).
 *  - Desk screen, changes every 30 s: focusx://checkin?r=desk:<libraryId>&c=123456
 *  - Printed and stuck up:            https://www.focusx.in/qr/checkin?r=desk:<libraryId>&s=<token>
 */
export type CheckinQr = { reader: string; code: string } | { reader: string; poster: string };

const READER_RE = /^[A-Za-z0-9:_-]{1,64}$/;
const POSTER_RE = /^[A-Za-z0-9_-]{24}$/;
const CODE_RE = /^\d{6}$/;

/** Checks r/s/c values taken from a link. Null when they are not a FocusX check-in. */
export function checkinFromParams(p: { r?: unknown; s?: unknown; c?: unknown }): CheckinQr | null {
  if (typeof p.r !== "string" || !READER_RE.test(p.r)) return null;
  if (typeof p.s === "string" && POSTER_RE.test(p.s)) return { reader: p.r, poster: p.s };
  if (typeof p.c === "string" && CODE_RE.test(p.c)) return { reader: p.r, code: p.c };
  return null;
}

/** Reads the text of a scanned QR. Null for any other QR, which must never reach the server. */
export function parseCheckinQr(data: string): CheckinQr | null {
  // No URL(): browsers disagree on the host and path of custom schemes such as focusx://.
  const m = /^(?:focusx:\/\/checkin\/?|https:\/\/(?:www\.)?focusx\.in\/qr\/checkin\/?)\?([^#]+)/i.exec(data.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  return checkinFromParams({ r: q.get("r"), s: q.get("s"), c: q.get("c") });
}

const REASONS: Record<string, string> = {
  wrong: "That code didn’t match. Use the code on the desk screen right now.",
  malformed: "Enter the 6-digit code shown at the desk.",
  already_used: "That code was already used. Wait for the next one.",
  poster_replaced: "The library has replaced this printed QR. Scan the new one, or ask the librarian.",
  busy: "Lots of scans at once. Please try again.",
  locked: "Too many wrong codes. Please wait a few minutes, or ask the librarian.",
  unknown_reader: "This library hasn’t switched on check-in codes yet. Ask the librarian.",
  NO_ACTIVE_PLAN: "You don’t have an active plan at this library right now.",
};

/** What to tell the student when a check-in is refused. */
export function checkinErrorText(httpStatus: number, body: { reason?: unknown; retryAfterMs?: unknown } | null): string {
  const reason = typeof body?.reason === "string" ? body.reason : "";
  if (reason === "locked" && typeof body?.retryAfterMs === "number" && body.retryAfterMs > 0) {
    const min = Math.ceil(body.retryAfterMs / 60_000);
    return `Too many wrong codes. Try again in ${min} minute${min === 1 ? "" : "s"}, or ask the librarian.`;
  }
  if (Object.hasOwn(REASONS, reason)) return REASONS[reason];
  // The site-wide limiter answers 429 without a reason (many students on one Wi-Fi).
  if (httpStatus === 429) return "Lots of people are checking in right now. Wait a few seconds and try again.";
  return "That didn’t go through. Please try again.";
}
