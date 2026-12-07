// FocusX reader v6: everything that touches the database. Routes stay thin.
import { createHmac, timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { startOfDayIST } from "@/lib/date-utils";
import prisma from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { processAttendanceIntent } from "@/lib/attendance-core";
import {
  MAX_MEMBER_NUMBER, bytes, deriveLibraryMemberKey, equalHashes, newSecret, open, readerCredentialMaterial, seal, sealContext, tokenHash,
} from "./keys";
import { encodeSnapshot, snapshotMac, type SnapshotMember } from "./snapshot";
import { attendanceAction, attendanceTime, initialOutcome, methodName, type JournalEntryIn } from "./journal";
import { DOOR_STEP_SECONDS, checkDoorCode, doorCode, stepAt, type DoorCodeStore } from "./door-code";
import { MAX_OTA_ATTEMPTS, checkRelease, releasePublicKey, wantsOffer } from "./firmware";

// ---- Reader authentication ---------------------------------------------------------

export interface ReaderPrincipal {
  relayId: string;
  libraryId: string;
  epoch: number;
  ackSeq: bigint;
  flags: number;
  rssiMin: number;
  syncKeySealed: Buffer;
}

/**
 * `Authorization: FXReader <base64url apiToken>`. The token is looked up by its
 * SHA-256, so the server never holds a usable token. No clock is involved: a reader
 * that lost time sync must still be able to upload and resync. Requires TLS with
 * certificate validation on the reader.
 */
export async function authenticateReader(req: Request): Promise<ReaderPrincipal | null> {
  const header = req.headers.get("authorization") ?? "";
  const m = /^FXReader ([A-Za-z0-9_-]{43})$/.exec(header.trim());
  if (!m) return null;
  const token = Buffer.from(m[1], "base64url");
  if (token.length !== 32) return null;
  const hash = tokenHash(token);
  const cred = await prisma.readerV6Credential.findUnique({
    where: { apiTokenHash: bytes(hash) },
    select: {
      relayId: true, libraryId: true, epoch: true, ackSeq: true, flags: true, rssiMin: true, syncKeySealed: true,
      apiTokenHash: true, revokedAt: true, relay: { select: { libraryId: true } },
    },
  });
  if (!cred || cred.revokedAt) return null;
  if (!equalHashes(Buffer.from(cred.apiTokenHash), hash)) return null;
  // A relay moved to another library must be provisioned again for it.
  if (cred.relay.libraryId !== cred.libraryId) return null;
  return {
    relayId: cred.relayId, libraryId: cred.libraryId, epoch: cred.epoch, ackSeq: cred.ackSeq,
    flags: cred.flags, rssiMin: cred.rssiMin, syncKeySealed: Buffer.from(cred.syncKeySealed),
  };
}

// ---- Provisioning (admin) -------------------------------------------------------------

/**
 * New credential for a relay. Returns the reader secret ONCE; the server keeps only
 * values derived from it. Re-provisioning revokes the old secret and starts a new
 * journal epoch (a new or re-flashed reader counts seq from 1 again).
 */
export async function provisionReader(relayId: string): Promise<{ readerSecret: Buffer; epoch: number; libraryId: string } | null> {
  const relay = await prisma.relay.findUnique({ where: { id: relayId }, select: { id: true, libraryId: true } });
  if (!relay) return null;
  const readerSecret = newSecret();
  const material = readerCredentialMaterial(relay.id, readerSecret);
  const row = await prisma.readerV6Credential.upsert({
    where: { relayId: relay.id },
    create: { relayId: relay.id, libraryId: relay.libraryId, ...material },
    update: {
      libraryId: relay.libraryId, ...material, epoch: { increment: 1 }, ackSeq: BigInt(0), revokedAt: null, provisionedAt: new Date(),
    },
    select: { epoch: true },
  });
  return { readerSecret, epoch: row.epoch, libraryId: relay.libraryId };
}

export async function revokeReader(relayId: string): Promise<boolean> {
  const r = await prisma.readerV6Credential.updateMany({ where: { relayId, revokedAt: null }, data: { revokedAt: new Date() } });
  return r.count > 0;
}

// ---- Member keys (app) -----------------------------------------------------------------

export class MemberNumbersExhaustedError extends Error {}

/**
 * Issues a fresh key (every call rotates; the phone keeps the last one it received).
 * memberNumber is assigned once and never changes. Readers learn the new key at
 * their next member sync; until then the phone's Bluetooth check-in is refused there
 * (the door code still works).
 */
export async function issueMemberKey(userId: string): Promise<{ memberNumber: number; memberKey: Buffer; keyVersion: number }> {
  const memberKey = newSecret();
  const keySealed = bytes(seal(memberKey, sealContext.memberKey(userId)));
  for (let attempt = 0; ; attempt++) {
    try {
      const row = await prisma.readerMemberCredential.upsert({
        where: { userId },
        create: { userId, keySealed },
        update: { keySealed, keyVersion: { increment: 1 }, issuedAt: new Date() },
        select: { memberNumber: true, keyVersion: true },
      });
      if (row.memberNumber > MAX_MEMBER_NUMBER) throw new MemberNumbersExhaustedError("member numbers exhausted");
      return { memberNumber: row.memberNumber, memberKey, keyVersion: row.keyVersion };
    } catch (e) {
      // Two first calls at once: one insert wins, the other retries as an update.
      if (attempt === 0 && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
}

// ---- Member list for a reader ---------------------------------------------------------

export interface ReaderSnapshot {
  bytes: Buffer;
  mac: string;
  count: number;
  truncated: number;
}

/**
 * The newest seq whose effect is already in the server's in/out state: the ack, or
 * just below the oldest stored-but-unprocessed accept of this epoch. The reader
 * replays its own accepts after this seq, so nothing stored but not yet applied
 * drops out of its in/out state.
 */
export async function appliedSeq(p: ReaderPrincipal): Promise<number> {
  const oldest = await prisma.readerJournalEntry.findFirst({
    where: { relayId: p.relayId, epoch: p.epoch, attendanceOutcome: null },
    orderBy: { seq: "asc" },
    select: { seq: true },
  });
  let s = p.ackSeq;
  if (oldest && oldest.seq - BigInt(1) < s) s = oldest.seq - BigInt(1);
  if (s > BigInt(0xffffffff)) s = BigInt(0xffffffff);
  return Number(s);
}

/**
 * Everyone with a confirmed, unpaused booking at the reader's library that has not
 * ended (including ones that start later: the reader enforces validFrom offline),
 * who has a member key. journalSeq = this reader's ack, so the reader replays its
 * own accepts that the server has not seen yet on top of the server's in/out state.
 */
export async function buildReaderSnapshot(p: ReaderPrincipal, now = new Date()): Promise<ReaderSnapshot> {
  const bookings = await prisma.booking.findMany({
    where: { libraryId: p.libraryId, status: "CONFIRMED", isPaused: false, endTime: { gte: now }, student: { readerMemberCredential: { isNot: null } } },
    select: {
      studentId: true, startTime: true, endTime: true,
      student: { select: { name: true, displayName: true, readerMemberCredential: { select: { memberNumber: true, keySealed: true } } } },
    },
  });
  const studentIds = [...new Set(bookings.map(b => b.studentId))];
  const inside = new Set<string>();
  if (studentIds.length) {
    // Latest log per student at this library, in one query.
    const rows = await prisma.$queryRaw<{ studentId: string; status: string }[]>`
      SELECT DISTINCT ON ("studentId") "studentId", "status"::text AS "status"
      FROM "CheckinLog"
      WHERE "libraryId" = ${p.libraryId} AND "studentId" IN (${Prisma.join(studentIds)})
      ORDER BY "studentId", "timestamp" DESC`;
    for (const r of rows) if (r.status === "CHECK_IN") inside.add(r.studentId);
  }
  const keyCache = new Map<string, Buffer>();
  const members: SnapshotMember[] = [];
  for (const b of bookings) {
    const cred = b.student.readerMemberCredential;
    if (!cred) continue;
    let lmk = keyCache.get(b.studentId);
    if (!lmk) {
      const memberKey = open(cred.keySealed, sealContext.memberKey(b.studentId));
      lmk = deriveLibraryMemberKey(memberKey, p.libraryId);
      memberKey.fill(0);
      keyCache.set(b.studentId, lmk);
    }
    members.push({
      number: cred.memberNumber,
      libraryMemberKey: lmk,
      validFrom: Math.floor(b.startTime.getTime() / 1000),
      validUntil: Math.floor(b.endTime.getTime() / 1000),
      inside: inside.has(b.studentId),
      name: b.student.displayName || b.student.name,
    });
  }
  const snap = encodeSnapshot(members, await appliedSeq(p));
  for (const k of keyCache.values()) k.fill(0);
  if (snap.truncated > 0) {
    logger.warn("reader_v6.snapshot_truncated", { relayId: p.relayId, libraryId: p.libraryId, kept: snap.count, left_out: snap.truncated });
  }
  const syncKey = open(p.syncKeySealed, sealContext.readerSyncKey(p.relayId));
  const mac = snapshotMac(syncKey, snap.bytes);
  syncKey.fill(0);
  return { bytes: snap.bytes, mac, count: snap.count, truncated: snap.truncated };
}

// ---- Journal upload ---------------------------------------------------------------------

/**
 * Stores the batch (duplicates ignored on (relay, epoch, seq)) and advances the ack.
 * The ack depends only on storage: attendance is processed afterwards, and an entry
 * the attendance rules refuse is recorded with its outcome, never blocking the queue.
 */
export async function storeJournal(p: ReaderPrincipal, entries: JournalEntryIn[]): Promise<{ stored: number; ackSeq: bigint }> {
  const maxSeq = entries.reduce((m, e) => (e.seq > m ? e.seq : m), 0);
  const result = await prisma.$transaction(async tx => {
    const created = await tx.readerJournalEntry.createMany({
      data: entries.map(e => ({
        relayId: p.relayId, epoch: p.epoch, seq: BigInt(e.seq), result: e.result, method: e.method, memberNumber: e.member,
        phoneTime: BigInt(e.phoneTime), readerTime: BigInt(e.readerTime), clockTrusted: e.clockTrusted, rssi: e.rssi,
        attendanceOutcome: initialOutcome(e.result),
      })),
      skipDuplicates: true,
    });
    const rows = await tx.$queryRaw<{ ackSeq: bigint }[]>`
      UPDATE "ReaderV6Credential" SET "ackSeq" = GREATEST("ackSeq", ${BigInt(maxSeq)})
      WHERE "relayId" = ${p.relayId} AND "epoch" = ${p.epoch}
      RETURNING "ackSeq"`;
    return { stored: created.count, ackSeq: rows[0]?.ackSeq ?? p.ackSeq };
  });
  return result;
}

/**
 * Turns stored accepts into attendance, oldest first. Safe to run again: each entry has
 * a fixed eventId, and processAttendanceIntent is idempotent on it. Stops at the first
 * infrastructure error and leaves the rest for the next upload.
 */
export async function processPendingAttendance(p: ReaderPrincipal, limit = 40): Promise<{ processed: number; pending: boolean }> {
  const pending = await prisma.readerJournalEntry.findMany({
    where: { relayId: p.relayId, attendanceOutcome: null },
    orderBy: [{ epoch: "asc" }, { seq: "asc" }],
    take: limit + 1,
  });
  const batch = pending.slice(0, limit);
  if (!batch.length) return { processed: 0, pending: false };
  const numbers = [...new Set(batch.map(e => e.memberNumber))];
  const creds = await prisma.readerMemberCredential.findMany({ where: { memberNumber: { in: numbers } }, select: { memberNumber: true, userId: true } });
  const userOf = new Map(creds.map(c => [c.memberNumber, c.userId]));
  let processed = 0;
  for (const e of batch) {
    const action = attendanceAction(e.result);
    const userId = userOf.get(e.memberNumber);
    let outcome: string;
    if (!action) outcome = "NOT_ATTENDANCE";
    else if (!userId) outcome = "UNKNOWN_MEMBER";
    else {
      const when = attendanceTime(
        { clockTrusted: e.clockTrusted, readerTime: Number(e.readerTime), phoneTime: Number(e.phoneTime) },
        e.receivedAt.getTime(),
      );
      try {
        const r = await processAttendanceIntent({
          studentId: userId, libraryId: p.libraryId, doorId: p.relayId, relayId: p.relayId, action,
          method: methodName(e.method), eventId: `v6:${p.relayId}:${e.epoch}:${e.seq}`, timestamp: when.at, isOfflineSync: true,
        });
        outcome = r.success ? String(r.status) : String((r as { code?: string; error?: string }).code ?? (r as { error?: string }).error ?? "REFUSED");
        if (when.source !== "reader") outcome += `@${when.source}`;
      } catch (err) {
        logger.error("reader_v6.attendance_failed", { relayId: p.relayId, seq: String(e.seq), message: (err as Error).message });
        return { processed, pending: true };
      }
    }
    await prisma.readerJournalEntry.update({ where: { id: e.id }, data: { attendanceOutcome: outcome.slice(0, 64), processedAt: new Date() } });
    processed++;
  }
  return { processed, pending: pending.length > limit };
}

// ---- Heartbeat ----------------------------------------------------------------------------

/** What a heartbeat answer carries when the reader should fetch a new image. */
export interface FirmwareOffer {
  otaCode: number;
  otaVersion: string;
  otaSize: number;
  otaSha256: string;
  otaSig: string;
}

function statCode(v: number | undefined): number | null {
  return v !== undefined && Number.isInteger(v) && v >= 1 && v <= 0x7fffffff ? v : null;
}

/**
 * Stores the heartbeat and returns the firmware offer, if any. The reader's own
 * version code and failure record (kept in its NVS) are mirrored here so the offer
 * stops after MAX_OTA_ATTEMPTS failed health checks, the same rule the reader applies.
 */
export async function recordHeartbeat(
  p: ReaderPrincipal,
  stats: Record<string, number>,
  firmware: string | null,
): Promise<FirmwareOffer | null> {
  const now = new Date();
  const fwCode = statCode(stats.fwCode);
  const failedCode = statCode(stats.otaFailedCode);
  const failedAttempts = Number.isInteger(stats.otaFailedAttempts) ? Math.min(Math.max(stats.otaFailedAttempts, 0), 1000) : 0;
  const [cred] = await prisma.$transaction([
    prisma.readerV6Credential.update({
      where: { relayId: p.relayId },
      data: {
        lastHeartbeatAt: now,
        lastHeartbeat: stats,
        ...(firmware ? { firmware } : {}),
        ...(fwCode != null ? { firmwareCode: fwCode } : {}),
        ...("otaFailedCode" in stats ? { otaFailedCode: failedCode, otaFailedAttempts: failedCode ? failedAttempts : 0 } : {}),
      },
      select: { firmwareCode: true, otaTargetCode: true, otaFailedCode: true, otaFailedAttempts: true },
    }),
    prisma.relay.update({
      where: { id: p.relayId },
      data: { lastSeenAt: now, status: "ONLINE", ...(firmware ? { firmwareVersion: firmware } : {}) },
    }),
  ]);
  // A reader that never reported its code gets no offer: it cannot be checked against.
  if (cred.firmwareCode == null || !wantsOffer(cred)) return null;
  const rel = await prisma.readerFirmwareRelease.findUnique({
    where: { versionCode: cred.otaTargetCode! },
    select: { versionCode: true, version: true, size: true, sha256: true, signature: true, yankedAt: true },
  });
  if (!rel || rel.yankedAt) return null;
  return {
    otaCode: rel.versionCode,
    otaVersion: rel.version,
    otaSize: rel.size,
    otaSha256: Buffer.from(rel.sha256).toString("hex"),
    otaSig: Buffer.from(rel.signature).toString("hex"),
  };
}

/** The image for a reader's current target, or null (not its target, yanked, missing). */
export async function firmwareForReader(p: ReaderPrincipal, code: number): Promise<Buffer | null> {
  const cred = await prisma.readerV6Credential.findUnique({ where: { relayId: p.relayId }, select: { otaTargetCode: true } });
  if (!cred || cred.otaTargetCode !== code) return null;
  const rel = await prisma.readerFirmwareRelease.findUnique({ where: { versionCode: code }, select: { image: true, yankedAt: true } });
  if (!rel || rel.yankedAt) return null;
  return Buffer.from(rel.image);
}

// ---- Door code ------------------------------------------------------------------------------

export class PrismaDoorCodeStore implements DoorCodeStore {
  async failuresSince(memberId: string, sinceMs: number): Promise<number[]> {
    const rows = await prisma.doorCodeFailure.findMany({ where: { userId: memberId, at: { gte: new Date(sinceMs) } }, select: { at: true } });
    return rows.map(r => r.at.getTime());
  }
  async recordFailure(memberId: string, readerId: string, atMs: number): Promise<void> {
    await prisma.doorCodeFailure.create({ data: { userId: memberId, relayId: readerId, at: new Date(atMs) } });
  }
  async claimStep(memberId: string, readerId: string, step: number): Promise<boolean> {
    try {
      await prisma.doorCodeClaim.create({ data: { userId: memberId, relayId: readerId, step: BigInt(step) } });
      return true;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return false;
      throw e;
    }
  }
}

/** The relay's door code key, or null if it has no live v6 credential. */
export async function readerCodeKey(relayId: string): Promise<{ codeKey: Buffer; libraryId: string } | null> {
  const cred = await prisma.readerV6Credential.findUnique({
    where: { relayId },
    select: { codeKeySealed: true, libraryId: true, revokedAt: true, flags: true, relay: { select: { libraryId: true } } },
  });
  if (!cred || cred.revokedAt || cred.relay.libraryId !== cred.libraryId) return null;
  if (!(cred.flags & 1)) return null; // door code switched off for this reader
  return { codeKey: open(cred.codeKeySealed, sealContext.readerCodeKey(relayId)), libraryId: cred.libraryId };
}

export type DoorCodeCheckIn =
  | { ok: true; status: string; repeated?: boolean }
  | { ok: false; reason: string; httpStatus: number; retryAfterMs?: number };

/**
 * The whole door-code flow for a signed-in member: find the reader, check the code
 * (lockouts, single use), then record the check-in or check-out. A retry after a lost
 * response finds the already-recorded event and answers the same success.
 */
export async function doorCodeCheckIn(userId: string, reader: string, typed: string, nowMs = Date.now()): Promise<DoorCodeCheckIn> {
  if (reader.startsWith(DESK_PREFIX)) return deskCodeCheckIn(userId, reader.slice(DESK_PREFIX.length), typed, nowMs);
  const relay = await prisma.relay.findFirst({ where: { OR: [{ id: reader }, { bleReaderId: reader }] }, select: { id: true } });
  const keyed = relay ? await readerCodeKey(relay.id) : null;
  if (!relay || !keyed) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  let outcome;
  try {
    outcome = await checkDoorCode({ store: new PrismaDoorCodeStore(), memberId: userId, readerId: relay.id, codeKey: keyed.codeKey, typed, nowMs });
  } finally {
    keyed.codeKey.fill(0);
  }
  const eventIdFor = (step: number) => `v6code:${relay.id}:${userId}:${step}`;
  const record = async (action: "CHECK_IN" | "CHECK_OUT", eventId: string): Promise<DoorCodeCheckIn> => {
    const r = await processAttendanceIntent({
      studentId: userId, libraryId: keyed.libraryId, doorId: relay.id, relayId: relay.id, action, method: "DOOR_CODE_V6",
      eventId, openDoor: false,
    });
    if (!r.success) {
      const code = (r as { code?: string }).code ?? "REFUSED";
      return { ok: false, reason: code, httpStatus: code === "NO_ACTIVE_PLAN" ? 403 : 409 };
    }
    return { ok: true, status: String(r.status) };
  };
  if (!outcome.ok) {
    if (outcome.reason === "already_used") return sameCodeAgain(userId, keyed.libraryId, eventIdFor(outcome.step), record);
    if (outcome.reason === "locked") return { ok: false, reason: "locked", httpStatus: 429, retryAfterMs: outcome.retryAfterMs };
    return { ok: false, reason: outcome.reason, httpStatus: outcome.reason === "malformed" ? 400 : 403 };
  }
  return record(await nextActionFor(userId, keyed.libraryId), eventIdFor(outcome.step));
}

/** A second scan this soon after the last one is a double scan, not a new action. */
const SAME_CODE_REPEAT_MS = 10_000;

/**
 * The member already used this code step. A student checks in with the code on
 * the screen and later scans the same code (it stays valid for up to a minute
 * and a half) to check out. So: a quick repeat or a retried request answers the
 * last result again; otherwise the same code does the opposite of the member's
 * current state. Each direction is recorded once per step (its own event id).
 */
async function sameCodeAgain(
  userId: string,
  libraryId: string,
  baseEventId: string,
  record: (action: "CHECK_IN" | "CHECK_OUT", eventId: string) => Promise<DoorCodeCheckIn>,
): Promise<DoorCodeCheckIn> {
  const done = await prisma.checkinLog.findUnique({ where: { eventId: baseEventId }, select: { status: true } });
  if (!done) return { ok: false, reason: "already_used", httpStatus: 403 };
  const last = await prisma.checkinLog.findFirst({
    where: { studentId: userId, libraryId },
    orderBy: { timestamp: "desc" },
    select: { status: true, timestamp: true },
  });
  if (!last || Date.now() - last.timestamp.getTime() < SAME_CODE_REPEAT_MS) {
    return { ok: true, status: last?.status ?? done.status, repeated: true };
  }
  const action = last.status === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
  return record(action, `${baseEventId}:${action}`);
}

// ---- Desk code (shown on the librarian dashboard, no reader) ---------------------------------

/** Reader id the app sends for a library's desk code: "desk:<libraryId>". */
export const DESK_PREFIX = "desk:";

/** The library's desk code key, created on first use. Null when switched off. */
async function deskCodeKey(libraryId: string, create: boolean): Promise<Buffer | null> {
  let row = await prisma.libraryDeskCode.findUnique({ where: { libraryId }, select: { codeKeySealed: true, enabled: true } });
  if (!row && create) {
    try {
      const key = newSecret();
      await prisma.libraryDeskCode.create({ data: { libraryId, codeKeySealed: bytes(seal(key, sealContext.deskCodeKey(libraryId))) } });
      key.fill(0);
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    }
    row = await prisma.libraryDeskCode.findUnique({ where: { libraryId }, select: { codeKeySealed: true, enabled: true } });
  }
  if (!row || !row.enabled) return null;
  return open(row.codeKeySealed, sealContext.deskCodeKey(libraryId));
}

/** The code to show right now and when it stops being current (server time). */
export async function currentDeskCode(libraryId: string, nowMs = Date.now()): Promise<{ code: string; reader: string; expiresAtMs: number; stepSeconds: number } | null> {
  const key = await deskCodeKey(libraryId, true);
  if (!key) return null;
  try {
    const sec = Math.floor(nowMs / 1000);
    return {
      code: doorCode(key, sec),
      reader: DESK_PREFIX + libraryId,
      expiresAtMs: (stepAt(sec) + 1) * DOOR_STEP_SECONDS * 1000,
      stepSeconds: DOOR_STEP_SECONDS,
    };
  } finally {
    key.fill(0);
  }
}

/** Same rules as a reader's door code: lockouts, single use per step, active plan required. */
async function deskCodeCheckIn(userId: string, libraryId: string, typed: string, nowMs: number): Promise<DoorCodeCheckIn> {
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(libraryId)) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  const key = await deskCodeKey(libraryId, false);
  if (!key) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  const readerId = DESK_PREFIX + libraryId;
  let outcome;
  try {
    outcome = await checkDoorCode({ store: new PrismaDoorCodeStore(), memberId: userId, readerId, codeKey: key, typed, nowMs });
  } finally {
    key.fill(0);
  }
  const eventIdFor = (step: number) => `v6desk:${libraryId}:${userId}:${step}`;
  const record = async (action: "CHECK_IN" | "CHECK_OUT", eventId: string): Promise<DoorCodeCheckIn> => {
    const r = await processAttendanceIntent({
      studentId: userId, libraryId, doorId: readerId, action, method: "DESK_CODE", eventId, openDoor: false,
    });
    if (!r.success) {
      const code = (r as { code?: string }).code ?? "REFUSED";
      return { ok: false, reason: code, httpStatus: code === "NO_ACTIVE_PLAN" ? 403 : 409 };
    }
    return { ok: true, status: String(r.status) };
  };
  if (!outcome.ok) {
    if (outcome.reason === "already_used") return sameCodeAgain(userId, libraryId, eventIdFor(outcome.step), record);
    if (outcome.reason === "locked") return { ok: false, reason: "locked", httpStatus: 429, retryAfterMs: outcome.retryAfterMs };
    return { ok: false, reason: outcome.reason, httpStatus: outcome.reason === "malformed" ? 400 : 403 };
  }
  return record(await nextActionFor(userId, libraryId), eventIdFor(outcome.step));
}

/** Which way a door-code entry goes: out if the member is inside now, else in. */
export async function nextActionFor(userId: string, libraryId: string): Promise<"CHECK_IN" | "CHECK_OUT"> {
  const last = await prisma.checkinLog.findFirst({ where: { studentId: userId, libraryId }, orderBy: { timestamp: "desc" }, select: { status: true } });
  return last?.status === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
}

// ---- Printed QR (a fixed QR the library prints and sticks up) --------------------------------
//
// For libraries with no screen at the desk. The QR never changes, so it carries a token
// derived from the library's desk code key: replacing the key (Replace QR) makes every
// printed copy stop working at once. No location or time check, by the owner's choice.
// Each scan flips the member's state (in -> out -> in) through processAttendanceIntent,
// which refuses a check-in while inside and a check-out while outside.

/** A second scan this soon after the member's last check-in or check-out changes nothing. */
export const POSTER_REPEAT_MS = 60_000;
const POSTER_TOKEN_RE = /^[A-Za-z0-9_-]{24}$/;

function posterTokenFor(key: Buffer, libraryId: string): string {
  return createHmac("sha256", key).update(`focusx-printed-qr|v1|${libraryId}`).digest().subarray(0, 18).toString("base64url");
}

/** The link printed in the QR. Opens the app's check-in screen (or a page that does). */
export function posterUrl(libraryId: string, token: string): string {
  const site = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.focusx.in").replace(/\/$/, "");
  return `${site}/qr/checkin?r=${encodeURIComponent(DESK_PREFIX + libraryId)}&s=${token}`;
}

/** The library's printed QR link, or null when check-in codes are switched off. */
export async function currentPosterQr(libraryId: string): Promise<{ url: string; reader: string; token: string } | null> {
  const key = await deskCodeKey(libraryId, true);
  if (!key) return null;
  try {
    const token = posterTokenFor(key, libraryId);
    return { url: posterUrl(libraryId, token), reader: DESK_PREFIX + libraryId, token };
  } finally {
    key.fill(0);
  }
}

/**
 * New desk code key: every printed QR stops working, and the screen code moves on
 * to new values (a code being typed at that moment fails once).
 */
export async function replaceDeskKey(libraryId: string): Promise<void> {
  const key = newSecret();
  try {
    const codeKeySealed = bytes(seal(key, sealContext.deskCodeKey(libraryId)));
    await prisma.libraryDeskCode.upsert({ where: { libraryId }, create: { libraryId, codeKeySealed }, update: { codeKeySealed } });
  } finally {
    key.fill(0);
  }
}

/**
 * Check in or out by scanning the printed QR. Safe against double scans, retried
 * requests and two scans at once:
 * - within POSTER_REPEAT_MS of the last change it answers the current state again;
 * - the event id is tied to the member's previous log row, so two simultaneous scans
 *   (or a retry) record at most one change;
 * - a check-in left open from an earlier day (the midnight auto check-out missed it)
 *   is closed first, so the scan checks the member in instead of out.
 */
export async function posterCheckIn(userId: string, reader: string, token: string, nowMs = Date.now()): Promise<DoorCodeCheckIn> {
  if (!reader.startsWith(DESK_PREFIX)) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  const libraryId = reader.slice(DESK_PREFIX.length);
  if (!/^[A-Za-z0-9_-]{1,60}$/.test(libraryId)) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  if (!POSTER_TOKEN_RE.test(token)) return { ok: false, reason: "malformed", httpStatus: 400 };
  const key = await deskCodeKey(libraryId, false);
  if (!key) return { ok: false, reason: "unknown_reader", httpStatus: 404 };
  let valid: boolean;
  try {
    const expected = Buffer.from(posterTokenFor(key, libraryId));
    const given = Buffer.from(token);
    valid = expected.length === given.length && timingSafeEqual(expected, given);
  } finally {
    key.fill(0);
  }
  if (!valid) return { ok: false, reason: "poster_replaced", httpStatus: 403 };

  const latest = () =>
    prisma.checkinLog.findFirst({
      where: { studentId: userId, libraryId },
      orderBy: { timestamp: "desc" },
      select: { id: true, status: true, timestamp: true },
    });
  const record = (action: "CHECK_IN" | "CHECK_OUT", eventId: string) =>
    processAttendanceIntent({ studentId: userId, libraryId, doorId: reader, action, method: "PRINTED_QR", eventId, openDoor: false });

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      let last = await latest();
      if (last && nowMs - last.timestamp.getTime() < POSTER_REPEAT_MS) {
        return { ok: true, status: last.status, repeated: true };
      }
      // Open check-in from an earlier day: close it, then this scan is an arrival.
      if (last?.status === "CHECK_IN" && last.timestamp < startOfDayIST(new Date(nowMs))) {
        const closed = await record("CHECK_OUT", `v6poster:${libraryId}:${userId}:${last.id}:STALE_OUT`);
        if (!closed.success && (closed as { code?: string }).code !== "ALREADY_CHECKED_OUT") {
          const code = (closed as { code?: string }).code ?? "REFUSED";
          return { ok: false, reason: code, httpStatus: code === "NO_ACTIVE_PLAN" ? 403 : 409 };
        }
        last = await latest();
      }
      const action = last?.status === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
      const r = await record(action, `v6poster:${libraryId}:${userId}:${last?.id ?? "first"}:${action}`);
      if (r.success) return { ok: true, status: String(r.status) };
      const code = (r as { code?: string }).code ?? "REFUSED";
      // Another scan or another method got there first: report where the member is now.
      if (code === "ALREADY_CHECKED_IN" || code === "ALREADY_CHECKED_OUT") {
        const now = await latest();
        return { ok: true, status: now?.status ?? (code === "ALREADY_CHECKED_IN" ? "CHECK_IN" : "CHECK_OUT"), repeated: true };
      }
      return { ok: false, reason: code, httpStatus: code === "NO_ACTIVE_PLAN" ? 403 : 409 };
    } catch (e) {
      // Two scans at the same moment: the serializable transaction makes one retry.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2034" && attempt < 2) continue;
      throw e;
    }
  }
  return { ok: false, reason: "busy", httpStatus: 409 };
}

// ---- Firmware releases (super-admin) ---------------------------------------------------------

export type AddReleaseResult =
  | { ok: true; created: boolean; code: number; version: string; size: number; sha256: string }
  | { ok: false; status: number; error: string };

/**
 * Stores a signed image after checking it against READER_V6_FW_PUBKEY. A version code
 * is written once: uploading the same image again is a no-op, a different image under
 * a code already used is refused (readers cache "known bad" by code).
 */
export async function addFirmwareRelease(image: Buffer, signature: Buffer, notes: string | null, byUserId: string): Promise<AddReleaseResult> {
  const pub = releasePublicKey();
  if (!pub) return { ok: false, status: 503, error: "READER_V6_FW_PUBKEY is not set to a valid P-256 public key" };
  const c = checkRelease(image, signature, pub);
  if (!c.ok) return { ok: false, status: 400, error: c.error };
  const shaHex = c.sha256.toString("hex");
  const existing = await prisma.readerFirmwareRelease.findUnique({ where: { versionCode: c.code }, select: { sha256: true } });
  if (existing) {
    if (Buffer.from(existing.sha256).equals(c.sha256)) return { ok: true, created: false, code: c.code, version: c.version, size: c.size, sha256: shaHex };
    return { ok: false, status: 409, error: `version code ${c.code} already holds a different image; bump FX_FIRMWARE_CODE` };
  }
  try {
    await prisma.readerFirmwareRelease.create({
      data: { versionCode: c.code, version: c.version, size: c.size, sha256: bytes(c.sha256), signature: bytes(signature), image: bytes(image), notes, createdById: byUserId },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { ok: false, status: 409, error: "uploaded concurrently; retry" };
    throw e;
  }
  return { ok: true, created: true, code: c.code, version: c.version, size: c.size, sha256: shaHex };
}

/** Yanks a release: never offered again, and readers targeting it drop the target. */
export async function yankFirmwareRelease(code: number): Promise<{ found: boolean; untargeted: number }> {
  return prisma.$transaction(async tx => {
    const r = await tx.readerFirmwareRelease.updateMany({ where: { versionCode: code, yankedAt: null }, data: { yankedAt: new Date() } });
    const found = r.count > 0 || (await tx.readerFirmwareRelease.count({ where: { versionCode: code } })) > 0;
    const t = await tx.readerV6Credential.updateMany({ where: { otaTargetCode: code }, data: { otaTargetCode: null } });
    return { found, untargeted: t.count };
  });
}

export type SetTargetResult = { ok: true; updated: number } | { ok: false; status: number; error: string };

/** Points readers at a release (or clears the target with null). "all" = every live v6 reader. */
export async function setFirmwareTarget(code: number | null, relayIds: string[] | "all"): Promise<SetTargetResult> {
  if (code != null) {
    const rel = await prisma.readerFirmwareRelease.findUnique({ where: { versionCode: code }, select: { yankedAt: true } });
    if (!rel) return { ok: false, status: 404, error: `no release with version code ${code}` };
    if (rel.yankedAt) return { ok: false, status: 409, error: `release ${code} is yanked` };
  }
  const where: Prisma.ReaderV6CredentialWhereInput = relayIds === "all" ? { revokedAt: null } : { relayId: { in: relayIds }, revokedAt: null };
  const r = await prisma.readerV6Credential.updateMany({ where, data: { otaTargetCode: code } });
  return { ok: true, updated: r.count };
}

/** Releases (without images) and where every live reader stands. */
export async function firmwareStatus() {
  const [releases, readers] = await Promise.all([
    prisma.readerFirmwareRelease.findMany({
      orderBy: { versionCode: "desc" },
      select: { versionCode: true, version: true, size: true, sha256: true, notes: true, createdAt: true, yankedAt: true },
    }),
    prisma.readerV6Credential.findMany({
      where: { revokedAt: null },
      select: { relayId: true, firmware: true, firmwareCode: true, otaTargetCode: true, otaFailedCode: true, otaFailedAttempts: true, lastHeartbeatAt: true },
      orderBy: { relayId: "asc" },
    }),
  ]);
  return {
    releases: releases.map(r => ({ ...r, sha256: Buffer.from(r.sha256).toString("hex") })),
    readers: readers.map(r => ({
      ...r,
      state:
        r.otaTargetCode == null ? "no-target"
        : r.firmwareCode != null && r.firmwareCode >= r.otaTargetCode ? "up-to-date"
        : r.otaFailedCode === r.otaTargetCode && r.otaFailedAttempts >= MAX_OTA_ATTEMPTS ? "gave-up"
        : r.otaFailedCode === r.otaTargetCode ? "retrying"
        : "pending",
    })),
  };
}
