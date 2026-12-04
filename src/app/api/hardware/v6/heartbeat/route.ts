// POST { firmware?, stats: { name: number } } -> { flags, rssiMin, serverTime, ackSeq, epoch,
//   [otaCode, otaVersion, otaSize, otaSha256, otaSig] }  (the last five only when offering an update)
// Once a minute. The answer carries the reader's config (feature flags, RSSI cutoff),
// so a flag change reaches the reader within a minute without another endpoint.
import { processPendingAttendance, recordHeartbeat } from "@/lib/reader-v6/service";
import { logger } from "@/lib/logger";
import { failure, json, readJson, readerGuard } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_STATS = 40;

export async function POST(req: Request) {
  const g = await readerGuard(req);
  if ("response" in g) return g.response;
  const body = (await readJson(req, 8 * 1024)) as { firmware?: unknown; stats?: unknown } | undefined;
  if (!body || typeof body !== "object") return json({ error: "Body must be JSON, at most 8 KB" }, 400);
  const stats: Record<string, number> = {};
  if (body.stats && typeof body.stats === "object") {
    for (const [k, v] of Object.entries(body.stats as Record<string, unknown>).slice(0, MAX_STATS)) {
      if (/^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(k) && typeof v === "number" && Number.isFinite(v)) stats[k] = v;
    }
  }
  const firmware = typeof body.firmware === "string" && /^[\w.+-]{1,32}$/.test(body.firmware) ? body.firmware : null;
  let offer;
  try {
    offer = await recordHeartbeat(g.principal, stats, firmware);
  } catch (err) {
    return failure("reader_v6.heartbeat_failed", err, { relayId: g.principal.relayId });
  }
  // Drain stored accepts not processed yet (a big upload, or an earlier outage), so they
  // reach attendance within a minute even if the reader has nothing new to upload.
  try {
    await processPendingAttendance(g.principal);
  } catch (err) {
    logger.error("reader_v6.heartbeat_drain_failed", { relayId: g.principal.relayId, message: (err as Error).message });
  }
  const p = g.principal;
  return json({
    flags: p.flags,
    rssiMin: p.rssiMin,
    serverTime: Math.floor(Date.now() / 1000),
    ackSeq: Number(p.ackSeq),
    epoch: p.epoch,
    ...(offer ?? {}),
  });
}
