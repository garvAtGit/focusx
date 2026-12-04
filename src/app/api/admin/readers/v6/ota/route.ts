// POST { versionCode: number | null, relayIds: string[] | "all" } -> { updated }
// Sets (or with null clears) the firmware target for v6 readers. Each reader sees the
// offer on its next heartbeat (within a minute), installs it when the room is quiet,
// and rolls itself back if the new image fails its health check. Roll out to one
// reader first, watch GET /api/admin/readers/v6/firmware, then widen.
//
// Super-admin session only (see lib/reader-v6/admin.ts).
import { setFirmwareTarget } from "@/lib/reader-v6/service";
import { requireSuperAdmin } from "@/lib/reader-v6/admin";
import { failure, json, readJson } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const MAX_IDS = 500;

export async function POST(req: Request) {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  const body = (await readJson(req, 64 * 1024)) as { versionCode?: unknown; relayIds?: unknown } | undefined;
  if (!body || typeof body !== "object") return json({ error: "Body must be JSON" }, 400);
  const v = body.versionCode;
  if (!(v === null || (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 0x7fffffff))) {
    return json({ error: "versionCode must be a version code or null" }, 400);
  }
  const ids = body.relayIds;
  let relayIds: string[] | "all";
  if (ids === "all") relayIds = "all";
  else if (Array.isArray(ids) && ids.length >= 1 && ids.length <= MAX_IDS && ids.every(x => typeof x === "string" && /^[\w-]{1,64}$/.test(x))) relayIds = ids as string[];
  else return json({ error: `relayIds must be "all" or 1..${MAX_IDS} relay ids` }, 400);
  try {
    const r = await setFirmwareTarget(v as number | null, relayIds);
    if (!r.ok) return json({ error: r.error }, r.status);
    logger.info("reader_v6.ota_target_set", { versionCode: v, scope: relayIds === "all" ? "all" : relayIds.length, updated: r.updated, by: admin.userId });
    return json({ versionCode: v, updated: r.updated });
  } catch (err) {
    return failure("reader_v6.ota_target_failed", err);
  }
}
