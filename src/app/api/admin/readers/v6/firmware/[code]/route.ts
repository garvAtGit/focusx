// DELETE -> yank a release: it is never offered again and readers targeting it lose
// the target. Readers that already installed it keep running it (no downgrades); ship
// a newer code to move them on. The row is kept as a record of what was released.
//
// Super-admin session only (see lib/reader-v6/admin.ts).
import { yankFirmwareRelease } from "@/lib/reader-v6/service";
import { requireSuperAdmin } from "@/lib/reader-v6/admin";
import { failure, json } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, ctx: { params: Promise<{ code: string }> }) {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  const { code: raw } = await ctx.params;
  if (!/^[1-9]\d{0,9}$/.test(raw) || Number(raw) > 0x7fffffff) return json({ error: "code must be a version code" }, 400);
  const code = Number(raw);
  try {
    const r = await yankFirmwareRelease(code);
    if (!r.found) return json({ error: "No such release" }, 404);
    logger.info("reader_v6.firmware_yanked", { code, untargeted: r.untargeted, by: admin.userId });
    return json({ code, yanked: true, untargeted: r.untargeted });
  } catch (err) {
    return failure("reader_v6.firmware_yank_failed", err, { code });
  }
}
