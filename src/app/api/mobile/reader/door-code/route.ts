// POST { reader, code } -> { ok, status } or { ok: false, reason, retryAfterMs? }
// POST { reader, poster } -> same, for the library's printed QR (fixed token, no code).
// `reader` is the relay id or its BLE reader id, as printed next to the screen or
// read over Bluetooth. Uses server time only. Lockouts: 5 wrong codes in 10 minutes,
// 15 per IST day; each code step works once per member per reader. The flow lives in
// doorCodeCheckIn() (tested in tests/reader-v6.test.ts).
import { authenticateMobileRequest } from "@/lib/mobile-auth";
import { doorCodeCheckIn, posterCheckIn } from "@/lib/reader-v6/service";
import { failure, json, kekGuard, readJson } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const k = kekGuard();
  if (k) return k;
  let auth;
  try {
    auth = await authenticateMobileRequest(req);
  } catch (err) {
    return failure("reader_v6.code_auth_failed", err);
  }
  if (!auth) return json({ error: "Unauthorized" }, 401);
  const body = (await readJson(req, 1024)) as { reader?: unknown; code?: unknown; poster?: unknown } | undefined;
  // Printed QR: { reader: "desk:<libraryId>", poster: "<token>" }. See posterCheckIn().
  if (body && typeof body.reader === "string" && typeof body.poster === "string") {
    if (body.reader.length > 64 || body.poster.length > 64) return json({ error: "Expected { reader, poster }" }, 400);
    try {
      const r = await posterCheckIn(auth.userId, body.reader, body.poster);
      if (r.ok) return json({ ok: true, status: r.status, ...(r.repeated ? { repeated: true } : {}) });
      return json({ ok: false, reason: r.reason, code: r.reason }, r.httpStatus);
    } catch (err) {
      return failure("reader_v6.printed_qr_failed", err, { userId: auth.userId });
    }
  }
  if (!body || typeof body.reader !== "string" || typeof body.code !== "string" || body.reader.length > 64 || body.code.length > 16) {
    return json({ error: "Expected { reader, code }" }, 400);
  }
  try {
    const r = await doorCodeCheckIn(auth.userId, body.reader, body.code);
    if (r.ok) return json({ ok: true, status: r.status });
    return json({ ok: false, reason: r.reason, code: r.reason, ...(r.retryAfterMs !== undefined ? { retryAfterMs: r.retryAfterMs } : {}) }, r.httpStatus);
  } catch (err) {
    return failure("reader_v6.door_code_failed", err, { userId: auth.userId });
  }
}
