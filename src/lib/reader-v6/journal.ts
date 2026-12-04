// Journal upload from v6 readers: validation and the attendance rules. Pure, so
// the rules are unit-tested without a database (tests/reader-v6.test.ts).

/** Result codes from the firmware (access_engine.h). */
export const RESULT = {
  AcceptedIn: 0x01,
  AcceptedOut: 0x02,
  AlreadyIn: 0x03,
  AlreadyOut: 0x04,
  Debounced: 0x05,
  BadMac: 0x10,
  TimeSkew: 0x11,
  Replay: 0x12,
  Expired: 0x13,
  ChallengeExpired: 0x14,
} as const;
const KNOWN_RESULTS = new Set<number>(Object.values(RESULT));

export const METHOD = { BleAdvert: 1, BleGatt: 2, DoorCode: 3, Card: 4 } as const;

export const MAX_BATCH = 100;

export interface JournalEntryIn {
  seq: number;
  result: number;
  method: number;
  member: number;
  phoneTime: number;
  readerTime: number;
  clockTrusted: boolean;
  rssi: number;
}

const isUint = (v: unknown, max: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;

export type ParseResult = { ok: true; entries: JournalEntryIn[] } | { ok: false; error: string };

/** Strict validation: one bad entry refuses the batch, so nothing half-valid is stored. */
export function parseJournalBatch(body: unknown): ParseResult {
  if (!body || typeof body !== "object") return { ok: false, error: "body must be an object" };
  const list = (body as { entries?: unknown }).entries;
  if (!Array.isArray(list) || list.length === 0) return { ok: false, error: "entries must be a non-empty array" };
  if (list.length > MAX_BATCH) return { ok: false, error: `at most ${MAX_BATCH} entries per batch` };
  const out: JournalEntryIn[] = [];
  const seen = new Set<number>();
  for (let i = 0; i < list.length; i++) {
    const e = list[i] as Record<string, unknown>;
    if (!e || typeof e !== "object") return { ok: false, error: `entry ${i}: not an object` };
    if (!isUint(e.seq, 0xffffffff) || e.seq === 0) return { ok: false, error: `entry ${i}: bad seq` };
    if (seen.has(e.seq)) return { ok: false, error: `entry ${i}: repeated seq` };
    seen.add(e.seq);
    if (!isUint(e.result, 0xff) || !KNOWN_RESULTS.has(e.result)) return { ok: false, error: `entry ${i}: unknown result` };
    if (!isUint(e.method, 4) || e.method === 0) return { ok: false, error: `entry ${i}: bad method` };
    // member 0 is legal for unauthenticated results (ChallengeExpired has no member).
    if (!isUint(e.member, 0xffffff)) return { ok: false, error: `entry ${i}: bad member` };
    if (!isUint(e.phoneTime, 0xffffffff) || !isUint(e.readerTime, 0xffffffff)) return { ok: false, error: `entry ${i}: bad time` };
    if (typeof e.clockTrusted !== "boolean") return { ok: false, error: `entry ${i}: bad clockTrusted` };
    if (typeof e.rssi !== "number" || !Number.isInteger(e.rssi) || e.rssi < -128 || e.rssi > 127) return { ok: false, error: `entry ${i}: bad rssi` };
    out.push({
      seq: e.seq, result: e.result, method: e.method, member: e.member,
      phoneTime: e.phoneTime, readerTime: e.readerTime, clockTrusted: e.clockTrusted, rssi: e.rssi,
    });
  }
  return { ok: true, entries: out };
}

/** The attendance action an entry causes, or null (denials and no-change results). */
export function attendanceAction(result: number): "CHECK_IN" | "CHECK_OUT" | null {
  if (result === RESULT.AcceptedIn) return "CHECK_IN";
  if (result === RESULT.AcceptedOut) return "CHECK_OUT";
  return null;
}

/** Outcome stored at insert time for entries that never touch attendance. */
export function initialOutcome(result: number): string | null {
  return attendanceAction(result) ? null : "NOT_ATTENDANCE";
}

export function methodName(method: number): string {
  switch (method) {
    case METHOD.BleAdvert: return "BLE_ADVERT_V6";
    case METHOD.BleGatt: return "BLE_GATT_V6";
    case METHOD.DoorCode: return "DOOR_CODE_V6";
    default: return "CARD_V6";
  }
}

const PHONE_TIME_MAX_AGE_MS = 7 * 86_400_000;
const PHONE_TIME_MAX_AHEAD_MS = 2 * 60_000;

const plausible = (ms: number, receivedAtMs: number) =>
  ms <= receivedAtMs + PHONE_TIME_MAX_AHEAD_MS && ms >= receivedAtMs - PHONE_TIME_MAX_AGE_MS;

/**
 * When the check-in happened. Every source must be plausible (not in the future,
 * at most 7 days before upload): the attendance log treats its latest timestamp as
 * the member's state, so one future-dated entry would freeze that member.
 * - Reader clock trusted and plausible: the reader's time.
 * - Else the phone's time (signed with the member's key), if plausible.
 * - Else when the server received it.
 */
export function attendanceTime(e: Pick<JournalEntryIn, "clockTrusted" | "readerTime" | "phoneTime">, receivedAtMs: number): { at: Date; source: "reader" | "phone" | "received" } {
  const readerMs = e.readerTime * 1000;
  if (e.clockTrusted && plausible(readerMs, receivedAtMs)) return { at: new Date(readerMs), source: "reader" };
  const phoneMs = e.phoneTime * 1000;
  if (plausible(phoneMs, receivedAtMs)) return { at: new Date(phoneMs), source: "phone" };
  return { at: new Date(receivedAtMs), source: "received" };
}
