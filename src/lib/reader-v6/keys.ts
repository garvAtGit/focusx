// FocusX reader v6: secrets and their storage.
//
// What the server keeps (never the reader's root secret):
//   per reader : sha256(apiToken), sealed codeKey, sealed syncMacKey
//   per member : sealed memberKey, memberNumber
// "Sealed" = AES-256-GCM under READER_V6_KEK, with the row and purpose bound in
// as additional data, so a ciphertext copied into another row or field fails to open.
//
// The reader derives the same three keys from readerSecret, which is generated
// here at provisioning, shown once, and then forgotten by the server.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export const MAX_MEMBER_NUMBER = 0xffffff;

const LABEL_CODE = "focusx-door-code-v1"; // must match firmware door_code.cpp
const LABEL_API = "focusx-reader-api-v1";
const LABEL_SYNC = "focusx-reader-sync-mac-v1";

/** Prisma Bytes columns want a Uint8Array over a plain ArrayBuffer (a copy, not a view). */
export function bytes(b: Buffer): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(b.length));
  out.set(b);
  return out;
}

export function newSecret(): Buffer {
  return randomBytes(32);
}

function hmac(key: Buffer, label: string): Buffer {
  return createHmac("sha256", key).update(label, "utf8").digest();
}

export function deriveCodeKey(readerSecret: Buffer): Buffer {
  return hmac(readerSecret, LABEL_CODE);
}
/** Bearer token the reader sends on every request (over TLS with certificate validation). */
export function deriveApiToken(readerSecret: Buffer): Buffer {
  return hmac(readerSecret, LABEL_API);
}
/** Key for the MAC on the member list, so a list that did not come from us is refused. */
export function deriveSyncMacKey(readerSecret: Buffer): Buffer {
  return hmac(readerSecret, LABEL_SYNC);
}

export function deriveLibraryMemberKey(memberKey: Buffer, libraryId: string): Buffer {
  if (memberKey.length !== 32) throw new RangeError("memberKey must be 32 bytes");
  return createHmac("sha256", memberKey).update(libraryId, "utf8").digest();
}

export function tokenHash(token: Buffer): Buffer {
  return createHash("sha256").update(token).digest();
}

export function equalHashes(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b);
}

// ---- Sealing ------------------------------------------------------------------

export class KekMissingError extends Error {
  constructor() {
    super("READER_V6_KEK is not configured");
  }
}

const SEAL_VERSION = 1;

function kek(): Buffer {
  const raw = process.env.READER_V6_KEK?.trim();
  if (!raw) throw new KekMissingError();
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new KekMissingError();
  return key;
}

/** True when sealing is possible; routes answer 503 otherwise (fail closed). */
export function kekConfigured(): boolean {
  try {
    kek();
    return true;
  } catch {
    return false;
  }
}

function aad(context: string): Buffer {
  return Buffer.from(`fx-v6-seal|${context}`, "utf8");
}

/** version(1) | iv(12) | tag(16) | ciphertext */
export function seal(plain: Buffer, context: string): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", kek(), iv);
  c.setAAD(aad(context));
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([SEAL_VERSION]), iv, c.getAuthTag(), body]);
}

export function open(sealed: Buffer | Uint8Array, context: string): Buffer {
  const b = Buffer.from(sealed);
  if (b.length < 29 || b[0] !== SEAL_VERSION) throw new Error("sealed value has an unknown format");
  const d = createDecipheriv("aes-256-gcm", kek(), b.subarray(1, 13));
  d.setAAD(aad(context));
  d.setAuthTag(b.subarray(13, 29));
  return Buffer.concat([d.update(b.subarray(29)), d.final()]);
}

export const sealContext = {
  readerCodeKey: (relayId: string) => `reader|${relayId}|code`,
  readerSyncKey: (relayId: string) => `reader|${relayId}|sync`,
  memberKey: (userId: string) => `member|${userId}|key`,
  deskCodeKey: (libraryId: string) => `desk|${libraryId}|code`,
};

/** Everything provisioning stores, derived from a fresh reader secret. */
export function readerCredentialMaterial(relayId: string, readerSecret: Buffer) {
  return {
    apiTokenHash: bytes(tokenHash(deriveApiToken(readerSecret))),
    codeKeySealed: bytes(seal(deriveCodeKey(readerSecret), sealContext.readerCodeKey(relayId))),
    syncKeySealed: bytes(seal(deriveSyncMacKey(readerSecret), sealContext.readerSyncKey(relayId))),
  };
}
