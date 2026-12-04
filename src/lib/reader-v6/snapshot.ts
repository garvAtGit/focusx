// Member list for a v6 reader, in the reader's own flash format (FXM2), so the
// reader checks the CRC and stores the bytes as they arrive. Must match
// focusx-reader-v6/firmware/.../src/core/persist.cpp exactly; the shared vector in
// tests/reader-v6.test.ts is decoded by the C++ host tests too.
//
//   header 20 B: "FXM2" | version u32 = 2 | count u32 | journalSeq u32 | crc32 u32
//   record 61 B: number u32 | libraryMemberKey 32 | validFrom u32 | validUntil u32 | inside u8 | name 16 (NUL padded)
// CRC-32 (ISO-HDLC) over header bytes 0..15, then every record. Big-endian throughout.
import { createHmac } from "node:crypto";
import { MAX_MEMBER_NUMBER } from "./keys";

export const SNAPSHOT_HEADER_LEN = 20;
export const MEMBER_RECORD_LEN = 61;
export const SNAPSHOT_VERSION = 2;
/** FX_MAX_MEMBERS in the firmware; a bigger list is refused by the reader as a whole. */
export const READER_MAX_MEMBERS = 600;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array, crc = 0): number {
  let c = ~crc >>> 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export interface SnapshotMember {
  number: number;
  libraryMemberKey: Buffer;
  validFrom: number; // unix seconds, 0 = none
  validUntil: number;
  inside: boolean;
  name: string;
}

/** First name + last initial, printable ASCII only, at most 15 characters ("Riya S"). */
export function displayName(full: string | null | undefined): string {
  const ascii = (full ?? "").normalize("NFKD").replace(/[^\x20-\x7e]/g, "").trim();
  const parts = ascii.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  let s = parts[0];
  if (parts.length > 1) s += " " + parts[parts.length - 1][0].toUpperCase();
  return s.slice(0, 15);
}

const u32 = (v: number) => {
  if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new RangeError("value is not a uint32");
  return v;
};

export interface EncodedSnapshot {
  bytes: Buffer;
  count: number;
  /** Members left out because the reader holds at most READER_MAX_MEMBERS. */
  truncated: number;
}

/**
 * A member with several bookings gets one record (the reader holds one window per
 * member). Windows that overlap or touch are merged. If there is a gap between them,
 * the record covers only the window in force at `nowS` (or the next one to start), so
 * the reader never accepts during the gap; the reader picks up the next window at a
 * later sync. 0 = no bound.
 */
export function mergeWindows(windows: { validFrom: number; validUntil: number }[], nowS: number): { validFrom: number; validUntil: number } {
  const lo = (w: { validFrom: number }) => w.validFrom;
  const hi = (w: { validUntil: number }) => (w.validUntil === 0 ? Infinity : w.validUntil);
  const sorted = [...windows].sort((a, b) => lo(a) - lo(b));
  const runs: { validFrom: number; validUntil: number }[] = [];
  for (const w of sorted) {
    const last = runs[runs.length - 1];
    if (last && lo(w) <= hi(last)) {
      if (hi(w) > hi(last)) last.validUntil = w.validUntil;
    } else runs.push({ ...w });
  }
  return runs.find(r => hi(r) >= nowS) ?? runs[runs.length - 1];
}

/**
 * Sorts by member number, gives each member one record (mergeWindows; inside if any
 * row says so), caps at READER_MAX_MEMBERS, and encodes.
 */
export function encodeSnapshot(members: SnapshotMember[], journalSeq: number, max = READER_MAX_MEMBERS, nowS = Math.floor(Date.now() / 1000)): EncodedSnapshot {
  const groups = new Map<number, SnapshotMember[]>();
  for (const m of members) {
    if (!Number.isInteger(m.number) || m.number < 1 || m.number > MAX_MEMBER_NUMBER) throw new RangeError("member number out of range");
    if (m.libraryMemberKey.length !== 32) throw new RangeError("libraryMemberKey must be 32 bytes");
    const g = groups.get(m.number);
    if (g) g.push(m);
    else groups.set(m.number, [m]);
  }
  const byNumber = new Map<number, SnapshotMember>();
  for (const [n, g] of groups) {
    const w = mergeWindows(g, nowS);
    byNumber.set(n, { ...g[0], validFrom: w.validFrom, validUntil: w.validUntil, inside: g.some(x => x.inside) });
  }
  const sorted = [...byNumber.values()].sort((a, b) => a.number - b.number);
  const kept = sorted.slice(0, max);
  const n = kept.length;
  const out = Buffer.alloc(SNAPSHOT_HEADER_LEN + n * MEMBER_RECORD_LEN);
  out.write("FXM2", 0, "ascii");
  out.writeUInt32BE(SNAPSHOT_VERSION, 4);
  out.writeUInt32BE(n, 8);
  out.writeUInt32BE(u32(journalSeq), 12);
  kept.forEach((m, i) => {
    const o = SNAPSHOT_HEADER_LEN + i * MEMBER_RECORD_LEN;
    out.writeUInt32BE(m.number, o);
    m.libraryMemberKey.copy(out, o + 4);
    out.writeUInt32BE(u32(m.validFrom), o + 36);
    out.writeUInt32BE(u32(m.validUntil), o + 40);
    out[o + 44] = m.inside ? 1 : 0;
    out.write(displayName(m.name), o + 45, 15, "ascii"); // byte 15 of the name stays 0
  });
  let c = crc32(out.subarray(0, 16));
  c = crc32(out.subarray(SNAPSHOT_HEADER_LEN), c);
  out.writeUInt32BE(c, 16);
  return { bytes: out, count: n, truncated: sorted.length - n };
}

/** HMAC-SHA256 over the whole snapshot, sent as X-FX-Sync-Mac (hex). */
export function snapshotMac(syncMacKey: Buffer, bytes: Buffer): string {
  return createHmac("sha256", syncMacKey).update(bytes).digest("hex");
}
