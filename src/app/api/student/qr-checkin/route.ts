import { getSession } from "@/app/actions/auth-actions";
import { doorCodeCheckIn, posterCheckIn } from "@/lib/reader-v6/service";
import { failure, json, kekGuard, readJson } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";

/**
 * Website check-in: the same two codes and the same rules as the app's
 * /api/mobile/reader/door-code, for a student signed in with the web session.
 *   { reader, code }    6-digit code from the desk screen (scanned or typed)
 *   { reader, poster }  printed QR
 * Not named /api/student/checkin*: the middleware treats that prefix as hardware
 * and skips the cross-site (CSRF) check, which a cookie login needs.
 */
export async function POST(req: Request) {
  const k = kekGuard();
  if (k) return k;
  let userId: string | undefined;
  try {
    userId = (await getSession())?.userId;
  } catch (err) {
    return failure("web_qr_checkin.auth_failed", err);
  }
  if (!userId) return json({ error: "Unauthorized" }, 401);

  const body = (await readJson(req, 1024)) as { reader?: unknown; code?: unknown; poster?: unknown } | null | undefined;
  const reader = body?.reader;
  const code = body?.code;
  const poster = body?.poster;
  if (typeof reader !== "string" || reader.length > 64) return json({ error: "Expected { reader, code } or { reader, poster }" }, 400);
  try {
    let r;
    if (typeof poster === "string" && poster.length <= 64) r = await posterCheckIn(userId, reader, poster);
    else if (typeof code === "string" && code.length <= 16) r = await doorCodeCheckIn(userId, reader, code);
    else return json({ error: "Expected { reader, code } or { reader, poster }" }, 400);
    if (r.ok) return json({ ok: true, status: r.status, ...(r.repeated ? { repeated: true } : {}) });
    return json({ ok: false, reason: r.reason, ...(r.retryAfterMs !== undefined ? { retryAfterMs: r.retryAfterMs } : {}) }, r.httpStatus);
  } catch (err) {
    return failure("web_qr_checkin.failed", err, { userId });
  }
}
