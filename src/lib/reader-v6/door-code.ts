// Door code check (focusx-reader-v6 SPEC.md section 2). Ported unchanged in logic
// from focusx-reader-v6/server-ts, where it is tested against the shared vectors.
import { createHmac, timingSafeEqual } from "node:crypto";

export const DOOR_STEP_SECONDS = 30;

/** RFC 4226 HOTP, SHA-1, dynamic truncation. */
export function hotp(key: Buffer, counter: bigint | number, digits = 6): string {
  if (digits < 6 || digits > 8) throw new RangeError("digits must be 6..8");
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(msg).digest();
  const o = h[19] & 0x0f;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function stepAt(unixSeconds: number): number {
  return Math.floor(unixSeconds / DOOR_STEP_SECONDS);
}

export function doorCode(codeKey: Buffer, unixSeconds: number): string {
  return hotp(codeKey, stepAt(unixSeconds), 6);
}

export interface DoorWindow {
  back: number;
  forward: number;
}
export const DEFAULT_WINDOW: DoorWindow = { back: 1, forward: 1 };

export function normaliseCode(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return /^\d{6}$/.test(digits) ? digits : null;
}

/** Matching step or null. Checks the whole window in constant time per step. */
export function matchDoorCode(codeKey: Buffer, typed: string, unixSeconds: number, window: DoorWindow = DEFAULT_WINDOW): number | null {
  const code = normaliseCode(typed);
  if (!code) return null;
  const now = stepAt(unixSeconds);
  const want = Buffer.from(code, "utf8");
  let found: number | null = null;
  for (let s = now - window.back; s <= now + window.forward; s++) {
    if (s < 0) continue;
    const ok = timingSafeEqual(Buffer.from(hotp(codeKey, s), "utf8"), want);
    if (ok && found === null) found = s;
  }
  return found;
}

export interface DoorCodeStore {
  failuresSince(memberId: string, sinceMs: number): Promise<number[]>;
  recordFailure(memberId: string, readerId: string, atMs: number): Promise<void>;
  /** Atomic (unique index). False = this step was already used by this member at this reader. */
  claimStep(memberId: string, readerId: string, step: number): Promise<boolean>;
}

export interface LockoutRules {
  shortWindowMs: number;
  shortLimit: number;
  tzOffsetMinutes: number;
  dailyLimit: number;
}
export const DEFAULT_LOCKOUT: LockoutRules = { shortWindowMs: 10 * 60_000, shortLimit: 5, tzOffsetMinutes: 330, dailyLimit: 15 };

export type DoorCodeOutcome =
  | { ok: true; step: number }
  | { ok: false; reason: "locked"; retryAfterMs: number }
  | { ok: false; reason: "already_used"; step: number }
  | { ok: false; reason: "malformed" | "wrong" };

export function startOfLocalDayMs(nowMs: number, tzOffsetMinutes: number): number {
  const off = tzOffsetMinutes * 60_000;
  return Math.floor((nowMs + off) / 86_400_000) * 86_400_000 - off;
}

export async function lockoutState(store: DoorCodeStore, memberId: string, nowMs: number, rules: LockoutRules = DEFAULT_LOCKOUT) {
  const dayStart = startOfLocalDayMs(nowMs, rules.tzOffsetMinutes);
  const since = Math.min(dayStart, nowMs - rules.shortWindowMs);
  const fails = (await store.failuresSince(memberId, since)).filter(t => t <= nowMs).sort((a, b) => a - b);
  const today = fails.filter(t => t >= dayStart);
  if (today.length >= rules.dailyLimit) return { locked: true, retryAfterMs: dayStart + 86_400_000 - nowMs };
  const recent = fails.filter(t => t > nowMs - rules.shortWindowMs);
  if (recent.length >= rules.shortLimit) {
    const oldest = recent[recent.length - rules.shortLimit];
    return { locked: true, retryAfterMs: oldest + rules.shortWindowMs - nowMs };
  }
  return { locked: false, retryAfterMs: 0 };
}

export async function checkDoorCode(args: {
  store: DoorCodeStore;
  memberId: string;
  readerId: string;
  codeKey: Buffer;
  typed: string;
  nowMs: number;
  window?: DoorWindow;
  rules?: LockoutRules;
}): Promise<DoorCodeOutcome> {
  const { store, memberId, readerId, codeKey, typed, nowMs } = args;
  const rules = args.rules ?? DEFAULT_LOCKOUT;
  const lock = await lockoutState(store, memberId, nowMs, rules);
  if (lock.locked) return { ok: false, reason: "locked", retryAfterMs: lock.retryAfterMs };
  if (!/^[\d\s-]+$/.test(typed) || typed.replace(/[\s-]/g, "").length !== 6) return { ok: false, reason: "malformed" };
  const step = matchDoorCode(codeKey, typed, Math.floor(nowMs / 1000), args.window ?? DEFAULT_WINDOW);
  if (step === null) {
    await store.recordFailure(memberId, readerId, nowMs);
    return { ok: false, reason: "wrong" };
  }
  if (!(await store.claimStep(memberId, readerId, step))) return { ok: false, reason: "already_used", step };
  return { ok: true, step };
}

export class MemoryDoorCodeStore implements DoorCodeStore {
  failures = new Map<string, number[]>();
  claimed = new Set<string>();
  async failuresSince(memberId: string, sinceMs: number) {
    return (this.failures.get(memberId) ?? []).filter(t => t >= sinceMs);
  }
  async recordFailure(memberId: string, _readerId: string, atMs: number) {
    const list = this.failures.get(memberId) ?? [];
    list.push(atMs);
    this.failures.set(memberId, list);
  }
  async claimStep(memberId: string, readerId: string, step: number) {
    const k = `${memberId}|${readerId}|${step}`;
    if (this.claimed.has(k)) return false;
    this.claimed.add(k);
    return true;
  }
}
