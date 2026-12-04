// GET: the member list for this reader, in the reader's flash format (FXM2).
// Headers: ETag (send it back as If-None-Match; 304 when nothing changed),
// X-FX-Sync-Mac (HMAC-SHA256 of the body under the reader's sync key; the reader
// refuses a list without a valid MAC), X-FX-Count, X-FX-Truncated.
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { buildReaderSnapshot } from "@/lib/reader-v6/service";
import { failure, readerGuard } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = await readerGuard(req);
  if ("response" in g) return g.response;
  try {
    const snap = await buildReaderSnapshot(g.principal);
    const etag = `"${createHash("sha256").update(snap.bytes).digest("hex").slice(0, 32)}"`;
    const headers = {
      "Cache-Control": "no-store",
      ETag: etag,
      "X-FX-Sync-Mac": snap.mac,
      "X-FX-Count": String(snap.count),
      "X-FX-Truncated": String(snap.truncated),
    };
    if (req.headers.get("if-none-match") === etag) return new NextResponse(null, { status: 304, headers });
    return new NextResponse(new Uint8Array(snap.bytes), {
      status: 200,
      headers: { ...headers, "Content-Type": "application/octet-stream", "Content-Length": String(snap.bytes.length) },
    });
  } catch (err) {
    return failure("reader_v6.members_failed", err, { relayId: g.principal.relayId });
  }
}
