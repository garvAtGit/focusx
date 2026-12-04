// GET ?code=N: the signed firmware image this reader has been offered (its current
// OTA target only). The reader checks size, SHA-256 and the release signature itself
// before switching slots, so this route is only a transport; it still refuses anything
// that is not the reader's own target, so one reader's token cannot pull other builds.
import { NextResponse } from "next/server";
import { firmwareForReader } from "@/lib/reader-v6/service";
import { failure, json, readerGuard } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const g = await readerGuard(req);
  if ("response" in g) return g.response;
  const raw = new URL(req.url).searchParams.get("code") ?? "";
  if (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > 0x7fffffff) return json({ error: "code must be a version code" }, 400);
  try {
    const image = await firmwareForReader(g.principal, Number(raw));
    if (!image) return json({ error: "Not offered to this reader" }, 404);
    return new NextResponse(new Uint8Array(image), {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(image.length),
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return failure("reader_v6.firmware_failed", err, { relayId: g.principal.relayId });
  }
}
