// GET  -> releases (no images) and each live v6 reader's firmware state.
// POST -> upload a signed release. Body: the raw .bin from arduino-cli. Headers:
//         x-fx-signature: 128 hex chars (r||s, from tools/fw-sign.mjs sign)
//         x-fx-notes:     optional, at most 200 chars
//         The version code and name are read from the image's FXV6FW tag, and the
//         signature is checked against READER_V6_FW_PUBKEY before anything is stored.
//         Uploading does not roll anything out: POST /api/admin/readers/v6/ota does.
//
// Super-admin session only (see lib/reader-v6/admin.ts).
import { addFirmwareRelease, firmwareStatus } from "@/lib/reader-v6/service";
import { requireSuperAdmin } from "@/lib/reader-v6/admin";
import { MAX_IMAGE_BYTES } from "@/lib/reader-v6/firmware";
import { failure, json } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  try {
    return json(await firmwareStatus());
  } catch (err) {
    return failure("reader_v6.firmware_status_failed", err);
  }
}

export async function POST(req: Request) {
  const admin = await requireSuperAdmin();
  if (!admin) return json({ error: "Unauthorized" }, 401);
  const sigHex = (req.headers.get("x-fx-signature") ?? "").trim();
  if (!/^[0-9a-fA-F]{128}$/.test(sigHex)) return json({ error: "x-fx-signature must be 128 hex chars" }, 400);
  const notesRaw = req.headers.get("x-fx-notes");
  const notes = notesRaw ? notesRaw.slice(0, 200) : null;
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_IMAGE_BYTES) return json({ error: `image larger than ${MAX_IMAGE_BYTES} bytes` }, 413);
  let image: Buffer;
  try {
    image = Buffer.from(await req.arrayBuffer());
  } catch {
    return json({ error: "Could not read the body" }, 400);
  }
  if (image.length > MAX_IMAGE_BYTES) return json({ error: `image larger than ${MAX_IMAGE_BYTES} bytes` }, 413);
  try {
    const r = await addFirmwareRelease(image, Buffer.from(sigHex, "hex"), notes, admin.userId);
    if (!r.ok) return json({ error: r.error }, r.status);
    logger.info("reader_v6.firmware_uploaded", { code: r.code, version: r.version, size: r.size, created: r.created, by: admin.userId });
    return json(r, r.created ? 201 : 200);
  } catch (err) {
    return failure("reader_v6.firmware_upload_failed", err);
  }
}
