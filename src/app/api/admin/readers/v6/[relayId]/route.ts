// POST   -> provision (or re-provision) a v6 reader. Returns the reader secret ONCE,
//           to be written into the reader over USB serial. The server keeps only
//           values derived from it.
// DELETE -> revoke the reader's credential (lost or stolen reader).
//
// Super-admin session only. Deliberately NOT verifyAdminAuth(): that also accepts
// RELAY_API_KEY, which is shipped inside reader firmware.
import { requireSuperAdmin } from "@/lib/reader-v6/admin";
import { provisionReader, revokeReader } from "@/lib/reader-v6/service";
import { failure, json, kekGuard } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ relayId: string }> }) {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  const k = kekGuard();
  if (k) return k;
  const { relayId } = await ctx.params;
  try {
    const r = await provisionReader(relayId);
    if (!r) return json({ error: "Relay not found" }, 404);
    logger.info("reader_v6.provisioned", { relayId, epoch: r.epoch, by: admin.userId });
    // The reader's serial command takes base64 (43 chars for 32 bytes) and the server
    // origin it should talk to; this one is the origin the admin reached.
    const secret = r.readerSecret.toString("base64url");
    r.readerSecret.fill(0);
    const origin = new URL(req.url).origin;
    return json({ relayId, libraryId: r.libraryId, epoch: r.epoch, readerSecret: secret, serialCommand: `provision ${origin} ${relayId} ${secret}` });
  } catch (err) {
    return failure("reader_v6.provision_failed", err, { relayId });
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ relayId: string }> }) {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  const { relayId } = await ctx.params;
  try {
    const revoked = await revokeReader(relayId);
    logger.info("reader_v6.revoked", { relayId, revoked, by: admin.userId });
    return json({ relayId, revoked });
  } catch (err) {
    return failure("reader_v6.revoke_failed", err, { relayId });
  }
}
