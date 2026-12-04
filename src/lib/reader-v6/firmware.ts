// Signed firmware for v6 readers (focusx-reader-v6/src/core/ota.h). The server never
// signs: releases are signed offline with tools/fw-sign.mjs, and the server only checks
// them against READER_V6_FW_PUBKEY before storing, so a server compromise cannot make
// a reader install anything. The reader checks the same signature again itself.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

export const MAX_IMAGE_BYTES = 3 * 1024 * 1024; // the reader's app slot (partitions.csv)
/** A reader stops retrying a release after this many failed health checks. */
export const MAX_OTA_ATTEMPTS = 3;

export function validVersionName(v: string): boolean {
  return /^[0-9A-Za-z.+-]{1,16}$/.test(v);
}

/** The exact signed bytes; must match fx::manifestText and tools/fw-sign.mjs. */
export function manifestText(code: number, version: string, size: number, sha256: Buffer): string {
  if (!Number.isInteger(code) || code < 1 || code > 0x7fffffff) throw new RangeError("bad version code");
  if (!validVersionName(version)) throw new RangeError("bad version name");
  if (!Number.isInteger(size) || size < 1) throw new RangeError("bad size");
  if (sha256.length !== 32) throw new RangeError("bad sha256");
  return `focusx-reader-v6-firmware\ncode=${code}\nversion=${version}\nsize=${size}\nsha256=${sha256.toString("hex")}\n`;
}

/** "FXV6FW|<code>|<version>|" inside the image; exactly one, or null. */
export function findFirmwareTag(img: Buffer): { code: number; version: string } | null {
  const tag = Buffer.from("FXV6FW|", "ascii");
  let found: { code: number; version: string } | null = null;
  for (let i = img.indexOf(tag); i !== -1; i = img.indexOf(tag, i + 1)) {
    const m = /^FXV6FW\|(\d{1,10})\|([0-9A-Za-z.+-]{1,16})\|/.exec(img.subarray(i, i + 7 + 10 + 1 + 16 + 1).toString("latin1"));
    if (!m) continue;
    const code = Number(m[1]);
    if (code < 1 || code > 0x7fffffff) continue;
    if (found) return null; // two tags: ambiguous
    found = { code, version: m[2] };
  }
  return found;
}

/** READER_V6_FW_PUBKEY: the release key's public half, 65-byte uncompressed P-256 point in hex. */
export function releasePublicKey(env = process.env.READER_V6_FW_PUBKEY): KeyObject | null {
  if (!env) return null;
  const raw = Buffer.from(env.trim(), "hex");
  if (raw.length !== 65 || raw[0] !== 0x04) return null;
  try {
    return publicKeyFromPoint(raw);
  } catch {
    return null;
  }
}

export function publicKeyFromPoint(raw: Buffer): KeyObject {
  return createPublicKey({
    key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33, 65).toString("base64url") },
    format: "jwk",
  });
}

export type ReleaseCheck =
  | { ok: true; code: number; version: string; size: number; sha256: Buffer }
  | { ok: false; error: string };

/**
 * Accepts an upload only if the image carries exactly one identity tag, fits the
 * reader's slot, and the signature (raw r||s) is valid for the manifest built from
 * the tag and the image itself. The code and version come from the binary, never
 * from the uploader.
 */
export function checkRelease(image: Buffer, signature: Buffer, pub: KeyObject): ReleaseCheck {
  if (image.length < 1 || image.length > MAX_IMAGE_BYTES) return { ok: false, error: `image must be 1..${MAX_IMAGE_BYTES} bytes` };
  if (image[0] !== 0xe9) return { ok: false, error: "not an ESP32 app image (magic byte)" };
  if (signature.length !== 64) return { ok: false, error: "signature must be 64 bytes (r||s)" };
  const tag = findFirmwareTag(image);
  if (!tag) return { ok: false, error: "no single FXV6FW identity tag in the image" };
  const sha256 = createHash("sha256").update(image).digest();
  const text = manifestText(tag.code, tag.version, image.length, sha256);
  const good = verify("sha256", Buffer.from(text, "utf8"), { key: pub, dsaEncoding: "ieee-p1363" }, signature);
  if (!good) return { ok: false, error: "signature does not verify with READER_V6_FW_PUBKEY" };
  return { ok: true, code: tag.code, version: tag.version, size: image.length, sha256 };
}

export interface OfferState {
  firmwareCode: number | null;
  otaTargetCode: number | null;
  otaFailedCode: number | null;
  otaFailedAttempts: number;
}

/** Whether to offer the target release to this reader now (the reader decides again). */
export function wantsOffer(s: OfferState): boolean {
  if (s.otaTargetCode == null) return false;
  if (s.firmwareCode != null && s.otaTargetCode <= s.firmwareCode) return false;
  if (s.otaFailedCode === s.otaTargetCode && s.otaFailedAttempts >= MAX_OTA_ATTEMPTS) return false;
  return true;
}
