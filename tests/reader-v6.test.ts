// FocusX reader v6 server side. Part 1 is pure (no database); part 2 runs the
// reader endpoints against the isolated test database (tests/setup.ts refuses any
// non-local URL).
//
// Shared vectors (TEST-ONLY keys) are the ones in focusx-reader-v6/vectors/vectors.json;
// the member-list vector below is also decoded by the reader's C++ host tests.
import assert from "node:assert/strict";
import test from "node:test";
import { createHash, createHmac, generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from "node:crypto";
import { writeFileSync } from "node:fs";

process.env.READER_V6_KEK = process.env.READER_V6_KEK || Buffer.alloc(32, 7).toString("base64"); // TEST-ONLY

import {
  bytes, deriveApiToken, deriveCodeKey, deriveLibraryMemberKey, deriveSyncMacKey, open, seal, sealContext, tokenHash,
} from "../src/lib/reader-v6/keys";
import { checkDoorCode, doorCode, hotp, MemoryDoorCodeStore } from "../src/lib/reader-v6/door-code";
import { crc32, displayName, encodeSnapshot, mergeWindows, MEMBER_RECORD_LEN, SNAPSHOT_HEADER_LEN, snapshotMac } from "../src/lib/reader-v6/snapshot";
import { attendanceAction, attendanceTime, parseJournalBatch, RESULT } from "../src/lib/reader-v6/journal";
import * as fw from "../src/lib/reader-v6/firmware";

const hex = (s: string) => Buffer.from(s, "hex");
// From focusx-reader-v6/vectors/vectors.json (TEST-ONLY).
const READER_SECRET = hex("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
const CODE_KEY = "94821d27b8857337c919902fc242e6a4306495d3b9ca9ec9871b1e06d0dcc9d5";
const MEMBER_KEY = hex("404142434445464748494a4b4c4d4e4f505152535455565758595a5b5c5d5e5f");
const LIBRARY_ID = "lib_test_0001";
const LMK = "bdd9f582833da19316ccb78d0a07479f8d77395d398977ac247ad9cae2174ae4";

// ---- Part 1: pure ---------------------------------------------------------------------

test("keys match the firmware's shared vectors", () => {
  assert.equal(deriveCodeKey(READER_SECRET).toString("hex"), CODE_KEY);
  assert.equal(deriveLibraryMemberKey(MEMBER_KEY, LIBRARY_ID).toString("hex"), LMK);
  assert.equal(hotp(hex("3132333435363738393031323334353637383930"), 0), "755224"); // RFC 4226
  // The three reader keys are independent of each other.
  const k = [deriveCodeKey(READER_SECRET), deriveApiToken(READER_SECRET), deriveSyncMacKey(READER_SECRET)].map(b => b.toString("hex"));
  assert.equal(new Set(k).size, 3);
});

test("sealed values open only in their own row and field", () => {
  const secret = Buffer.alloc(32, 9);
  const s = seal(secret, sealContext.memberKey("user-a"));
  assert.deepEqual(open(s, sealContext.memberKey("user-a")), secret);
  assert.throws(() => open(s, sealContext.memberKey("user-b")));
  assert.throws(() => open(s, sealContext.readerCodeKey("user-a")));
  for (let i = 0; i < s.length; i++) {
    const bad = Buffer.from(s);
    bad[i] ^= 1;
    assert.throws(() => open(bad, sealContext.memberKey("user-a")), `flip at byte ${i} must be caught`);
  }
  // Same input seals differently every time (random IV).
  assert.notDeepEqual(seal(secret, "x"), seal(secret, "x"));
  assert.ok(bytes(s) instanceof Uint8Array && bytes(s).length === s.length);
});

test("sealing fails closed without the KEK", () => {
  const saved = process.env.READER_V6_KEK;
  try {
    delete process.env.READER_V6_KEK;
    assert.throws(() => seal(Buffer.alloc(32), "x"), /READER_V6_KEK/);
    process.env.READER_V6_KEK = Buffer.alloc(16).toString("base64"); // wrong length
    assert.throws(() => seal(Buffer.alloc(32), "x"), /READER_V6_KEK/);
  } finally {
    process.env.READER_V6_KEK = saved;
  }
});

test("door code: window, single use, lockout", async () => {
  const ck = hex(CODE_KEY);
  const store = new MemoryDoorCodeStore();
  const now = 1_764_000_000_000;
  const code = doorCode(ck, Math.floor(now / 1000));
  const ok = await checkDoorCode({ store, memberId: "m", readerId: "r", codeKey: ck, typed: `${code.slice(0, 3)} ${code.slice(3)}`, nowMs: now });
  assert.equal(ok.ok, true);
  const again = await checkDoorCode({ store, memberId: "m", readerId: "r", codeKey: ck, typed: code, nowMs: now });
  assert.deepEqual(again, { ok: false, reason: "already_used", step: Math.floor(now / 1000 / 30) });
  // Another member may use the same code.
  assert.equal((await checkDoorCode({ store, memberId: "m2", readerId: "r", codeKey: ck, typed: code, nowMs: now })).ok, true);
  assert.deepEqual(await checkDoorCode({ store, memberId: "m", readerId: "r", codeKey: ck, typed: "abc", nowMs: now }), { ok: false, reason: "malformed" });
  const wrong = code === "000000" ? "111111" : "000000";
  for (let i = 0; i < 5; i++) await checkDoorCode({ store, memberId: "x", readerId: "r", codeKey: ck, typed: wrong, nowMs: now + i });
  const locked = await checkDoorCode({ store, memberId: "x", readerId: "r", codeKey: ck, typed: code, nowMs: now + 10 });
  assert.equal(locked.ok, false);
  assert.equal(!locked.ok && locked.reason, "locked");
});

// The member-list vector. Regenerate with FX_WRITE_SNAPSHOT_VECTOR=<path to
// focusx-reader-v6/vectors/snapshot_v2.json> only if the format changes on purpose.
const SNAPSHOT_FIXTURE = {
  journalSeq: 777,
  members: [
    { number: 0xffffff, libraryMemberKey: hex(CODE_KEY), validFrom: 1, validUntil: 2, inside: false, name: "Max Member Number" },
    { number: 1234, libraryMemberKey: hex(LMK), validFrom: 1_764_000_000, validUntil: 1_766_592_000, inside: true, name: "Riya Sharma" },
    { number: 7, libraryMemberKey: hex(LMK), validFrom: 0, validUntil: 0, inside: false, name: "" },
    // Same member again (second booking): merged, widest validity, inside wins.
    { number: 1234, libraryMemberKey: hex(LMK), validFrom: 1_763_000_000, validUntil: 1_765_000_000, inside: false, name: "Riya Sharma" },
  ],
};
const SNAPSHOT_SHA256 = "cc3a3fe564a95b55cd642b19e6cad85b02e9106275825a69f9b41173d2602a6d";

test("member list: exact reader format, sorted, merged, CRC over header and records", () => {
  const snap = encodeSnapshot(SNAPSHOT_FIXTURE.members, SNAPSHOT_FIXTURE.journalSeq);
  const b = snap.bytes;
  assert.equal(snap.count, 3);
  assert.equal(b.length, SNAPSHOT_HEADER_LEN + 3 * MEMBER_RECORD_LEN);
  assert.equal(b.subarray(0, 4).toString("ascii"), "FXM2");
  assert.equal(b.readUInt32BE(4), 2);
  assert.equal(b.readUInt32BE(8), 3);
  assert.equal(b.readUInt32BE(12), 777);
  const crc = crc32(b.subarray(SNAPSHOT_HEADER_LEN), crc32(b.subarray(0, 16)));
  assert.equal(b.readUInt32BE(16), crc);
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  const nums = [0, 1, 2].map(i => b.readUInt32BE(SNAPSHOT_HEADER_LEN + i * MEMBER_RECORD_LEN));
  assert.deepEqual(nums, [7, 1234, 0xffffff]);
  const riya = SNAPSHOT_HEADER_LEN + MEMBER_RECORD_LEN;
  assert.equal(b.readUInt32BE(riya + 36), 1_763_000_000);
  assert.equal(b.readUInt32BE(riya + 40), 1_766_592_000);
  assert.equal(b[riya + 44], 1);
  assert.equal(b.subarray(riya + 45, riya + 61).toString("ascii").replace(/\0+$/, ""), "Riya S");
  assert.equal(b[riya + 60], 0, "name byte 15 stays NUL");
  const out = process.env.FX_WRITE_SNAPSHOT_VECTOR;
  if (out) {
    writeFileSync(out, JSON.stringify({
      _note: "TEST-ONLY. Written by dashboard tests/reader-v6.test.ts (the server encoder); decoded by host-tests.",
      journalSeq: 777, count: 3, numbers: [7, 1234, 16777215], hex: b.toString("hex"),
    }, null, 2) + "\n");
  }
  const digest = createHash("sha256").update(b).digest("hex");
  if (!process.env.FX_PRINT_SNAPSHOT_SHA) assert.equal(digest, SNAPSHOT_SHA256, "format changed: update the vector on purpose");
  else console.log("snapshot sha256", digest);
});

test("member list: cap at the reader's 600, and display names", () => {
  const many = Array.from({ length: 605 }, (_, i) => ({ number: 605 - i, libraryMemberKey: hex(LMK), validFrom: 0, validUntil: 0, inside: false, name: "A" }));
  const s = encodeSnapshot(many, 0);
  assert.equal(s.count, 600);
  assert.equal(s.truncated, 5);
  assert.equal(s.bytes.readUInt32BE(SNAPSHOT_HEADER_LEN), 1, "lowest numbers kept, in order");
  assert.equal(displayName("riya sharma"), "riya S");
  assert.equal(displayName("  Ánanya   K.  Rao "), "Ananya R");
  assert.equal(displayName("गर्व"), "");
  assert.equal(displayName("Abcdefghijklmnopqrst"), "Abcdefghijklmno");
  assert.throws(() => encodeSnapshot([{ ...many[0], number: 0 }], 0));
  assert.throws(() => encodeSnapshot([{ ...many[0], libraryMemberKey: Buffer.alloc(31) }], 0));
  const mac = snapshotMac(Buffer.alloc(32, 1), s.bytes);
  assert.equal(mac, createHmac("sha256", Buffer.alloc(32, 1)).update(s.bytes).digest("hex"));
});

test("journal batch validation is strict", () => {
  const good = { seq: 5, result: 1, method: 1, member: 1234, phoneTime: 1_764_000_000, readerTime: 1_764_000_001, clockTrusted: true, rssi: -60 };
  assert.equal(parseJournalBatch({ entries: [good] }).ok, true);
  assert.equal(parseJournalBatch({ entries: [{ ...good, result: 0x14, member: 0 }] }).ok, true, "challenge expiry has no member");
  const bad: unknown[] = [
    null, {}, { entries: [] }, { entries: Array(101).fill(good) },
    { entries: [{ ...good, seq: 0 }] }, { entries: [{ ...good, seq: 2 ** 32 }] }, { entries: [good, good] },
    { entries: [{ ...good, result: 0x99 }] }, { entries: [{ ...good, method: 0 }] }, { entries: [{ ...good, member: 2 ** 24 }] },
    { entries: [{ ...good, phoneTime: -1 }] }, { entries: [{ ...good, clockTrusted: 1 }] }, { entries: [{ ...good, rssi: 200 }] },
    { entries: [{ ...good, seq: 1.5 }] }, { entries: [{ ...good, seq: "5" }] },
  ];
  for (const b of bad) assert.equal(parseJournalBatch(b).ok, false, JSON.stringify(b)?.slice(0, 80));
});

test("attendance rules: only accepts count; time comes from a trusted source", () => {
  assert.equal(attendanceAction(RESULT.AcceptedIn), "CHECK_IN");
  assert.equal(attendanceAction(RESULT.AcceptedOut), "CHECK_OUT");
  for (const r of [RESULT.AlreadyIn, RESULT.Debounced, RESULT.BadMac, RESULT.Replay]) assert.equal(attendanceAction(r), null);
  const recv = 1_764_000_000_000;
  assert.equal(attendanceTime({ clockTrusted: true, readerTime: 1_763_999_000, phoneTime: 1 }, recv).source, "reader");
  assert.equal(attendanceTime({ clockTrusted: false, readerTime: 5, phoneTime: 1_763_999_000 }, recv).source, "phone");
  assert.equal(attendanceTime({ clockTrusted: false, readerTime: 5, phoneTime: 1_764_001_000 }, recv).source, "received", "phone in the future");
  assert.equal(attendanceTime({ clockTrusted: false, readerTime: 5, phoneTime: 1_763_000_000 }, recv).source, "received", "phone older than 7 days");
  // A trusted reader clock that is wrong (RTC reset forward) must not freeze the member's state.
  assert.equal(attendanceTime({ clockTrusted: true, readerTime: 1_900_000_000, phoneTime: 1_763_999_000 }, recv).source, "phone", "reader in the future");
  assert.equal(attendanceTime({ clockTrusted: true, readerTime: 1_000_000_000, phoneTime: 1_900_000_000 }, recv).source, "received", "both implausible");
});

test("booking windows: overlaps merge, a gap is never covered", () => {
  const w = (validFrom: number, validUntil: number) => ({ validFrom, validUntil });
  assert.deepEqual(mergeWindows([w(100, 200), w(150, 300)], 120), w(100, 300), "overlap");
  assert.deepEqual(mergeWindows([w(200, 300), w(100, 200)], 120), w(100, 300), "touching, unsorted");
  assert.deepEqual(mergeWindows([w(100, 200), w(500, 600)], 150), w(100, 200), "in the first, gap after");
  assert.deepEqual(mergeWindows([w(100, 200), w(500, 600)], 300), w(500, 600), "in the gap: next window, not both");
  assert.deepEqual(mergeWindows([w(100, 200), w(500, 600)], 900), w(500, 600), "all past: the last");
  assert.deepEqual(mergeWindows([w(100, 0), w(500, 600)], 900), w(100, 0), "open-ended covers all");
  const k = Buffer.alloc(32, 1);
  const snap = encodeSnapshot([
    { number: 9, libraryMemberKey: k, validFrom: 100, validUntil: 200, inside: false, name: "A" },
    { number: 9, libraryMemberKey: k, validFrom: 500, validUntil: 600, inside: true, name: "A" },
  ], 0, 600, 150);
  assert.equal(snap.count, 1);
  assert.equal(snap.bytes.readUInt32BE(SNAPSHOT_HEADER_LEN + 40), 200, "gap not covered");
  assert.equal(snap.bytes[SNAPSHOT_HEADER_LEN + 44], 1, "inside if any row says so");
});

// ---- Part 2: endpoints against the isolated test database ---------------------------------

// ---- Firmware releases (pure) -----------------------------------------------------------
// From focusx-reader-v6/vectors/vectors.json "firmware" (TEST-ONLY key, signed in Python,
// verified by the reader's mbedTLS code in the host tests).
const FW_TEST_PUB = "0463b2dc326dda11fac646e3e5d4083ae46aa86a3f1c51fdbdee789294ddd1b0c4e7ab22a6b04b448ff37b57e6251244b777a1f933c31b1cfcb4ea60ba84f4a6b4";
const FW_TEST_SIG = "e3719fdb28b2d4b0dfb8220fd65dc44a8506be0336e86f86a6a9595a4e223471660166495ad2b0968646d6a1b745c6cf6d46cd6aa08fced9b5220a7802740238";
const FW_TEST_SHA = "074b5bb2df0a60ddcb87324e02ab0aab609e6674b41167208df2b52ada8723cf";

/** A TEST-ONLY release key and a helper that builds and signs a fake image with it. */
function testReleaseKey() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const pointHex = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")]).toString("hex");
  const image = (code: number, version: string, size = 4096, fill = 0x5a) => {
    const b = Buffer.alloc(size, fill);
    b[0] = 0xe9;
    b.write(`FXV6FW|${code}|${version}|`, 100, "latin1");
    return b;
  };
  const signImage = (img: Buffer) => {
    const t = fw.findFirmwareTag(img)!;
    const text = fw.manifestText(t.code, t.version, img.length, createHash("sha256").update(img).digest());
    return cryptoSign("sha256", Buffer.from(text, "utf8"), { key: privateKey, dsaEncoding: "ieee-p1363" });
  };
  return { pointHex, pub: fw.publicKeyFromPoint(hex(pointHex)), image, signImage };
}

test("reader keys and upload batch match the firmware's vectors", () => {
  assert.equal(deriveApiToken(READER_SECRET).toString("hex"), "4fdb1fae237277687aaf35ac13155b38c5dd9be97cef3ac4fc2702d7945dd1d4");
  assert.equal(deriveSyncMacKey(READER_SECRET).toString("hex"), "e9cbea86a4a262a04243e21d00ec20371311535e8c11f4aa5e27cd31c6bfc682");
  // The exact JSON the reader's encodeBatch produces (host-tests kBatchVector).
  const batch =
    '{"entries":[{"seq":41,"result":1,"method":1,"member":1234,"phoneTime":1764400000,"readerTime":1764400001,"clockTrusted":true,"rssi":-61},' +
    '{"seq":43,"result":16,"method":2,"member":7,"phoneTime":0,"readerTime":1764400050,"clockTrusted":false,"rssi":-128},' +
    '{"seq":44,"result":20,"method":2,"member":0,"phoneTime":0,"readerTime":4294967295,"clockTrusted":true,"rssi":127}]}';
  const p = parseJournalBatch(JSON.parse(batch));
  assert.ok(p.ok, JSON.stringify(p));
  if (p.ok) assert.deepEqual(p.entries.map(e => e.seq), [41, 43, 44]);
});

test("firmware: manifest and signature match the reader's", () => {
  const text = fw.manifestText(7, "6.0.7-test", 123456, hex(FW_TEST_SHA));
  assert.equal(text, `focusx-reader-v6-firmware\ncode=7\nversion=6.0.7-test\nsize=123456\nsha256=${FW_TEST_SHA}\n`);
  const pub = fw.releasePublicKey(FW_TEST_PUB)!;
  assert.ok(pub);
  const ok = (t: string, s: Buffer) => cryptoVerify("sha256", Buffer.from(t, "utf8"), { key: pub, dsaEncoding: "ieee-p1363" }, s);
  assert.ok(ok(text, hex(FW_TEST_SIG)), "Python-signed vector verifies in node");
  assert.ok(!ok(text.replace("code=7", "code=8"), hex(FW_TEST_SIG)));
  for (const bad of ["", "zz", FW_TEST_PUB.slice(0, 128), "02" + FW_TEST_PUB.slice(2, 66), FW_TEST_PUB.slice(0, 128) + "b5"]) {
    assert.equal(fw.releasePublicKey(bad), null, `refused: ${bad.slice(0, 10)}`);
  }
  assert.throws(() => fw.manifestText(0, "6.0.0", 1, hex(FW_TEST_SHA)));
  assert.throws(() => fw.manifestText(1, "6 0", 1, hex(FW_TEST_SHA)));
  assert.throws(() => fw.manifestText(1, "6.0.0", 1, Buffer.alloc(31)));
});

test("firmware: identity tag and release checks", () => {
  const k = testReleaseKey();
  const img = k.image(12, "6.1.0");
  // The parser's own constant ("FXV6FW|" then NUL) also sits in real images.
  img.write("FXV6FW|\0", 40, "latin1");
  assert.deepEqual(fw.findFirmwareTag(img), { code: 12, version: "6.1.0" });
  const two = Buffer.from(img);
  two.write("FXV6FW|13|6.1.1|", 2000, "latin1");
  assert.equal(fw.findFirmwareTag(two), null, "two tags: refuse");
  assert.equal(fw.findFirmwareTag(img.subarray(0, 110)), null, "cut off mid-tag");

  const sig = k.signImage(img);
  const good = fw.checkRelease(img, sig, k.pub);
  assert.ok(good.ok && good.code === 12 && good.version === "6.1.0" && good.size === 4096);
  const flipped = Buffer.from(img);
  flipped[3000] ^= 1;
  assert.equal(fw.checkRelease(flipped, sig, k.pub).ok, false, "one changed byte");
  assert.equal(fw.checkRelease(img, sig, testReleaseKey().pub).ok, false, "another key");
  assert.equal(fw.checkRelease(img, sig.subarray(0, 63), k.pub).ok, false);
  const noMagic = Buffer.from(img);
  noMagic[0] = 0;
  assert.equal(fw.checkRelease(noMagic, k.signImage(noMagic), k.pub).ok, false);
  assert.equal(fw.checkRelease(two, sig, k.pub).ok, false);
  const big = k.image(12, "6.1.0", fw.MAX_IMAGE_BYTES + 1);
  assert.equal(fw.checkRelease(big, k.signImage(big), k.pub).ok, false);
  const fits = k.image(12, "6.1.0", fw.MAX_IMAGE_BYTES);
  assert.ok(fw.checkRelease(fits, k.signImage(fits), k.pub).ok, "exactly one slot fits");

  const s = { firmwareCode: 5, otaTargetCode: 6, otaFailedCode: null, otaFailedAttempts: 0 };
  assert.ok(fw.wantsOffer(s));
  assert.ok(!fw.wantsOffer({ ...s, otaTargetCode: null }));
  assert.ok(!fw.wantsOffer({ ...s, otaTargetCode: 5 }), "same version");
  assert.ok(!fw.wantsOffer({ ...s, otaTargetCode: 4 }), "no downgrades");
  assert.ok(fw.wantsOffer({ ...s, otaFailedCode: 6, otaFailedAttempts: 2 }), "a power blip is not a verdict");
  assert.ok(!fw.wantsOffer({ ...s, otaFailedCode: 6, otaFailedAttempts: 3 }));
  assert.ok(fw.wantsOffer({ ...s, otaFailedCode: 5, otaFailedAttempts: 3 }), "an older failure does not block");
});

test("reader endpoints end to end", async t => {
  const { default: prisma } = await import("../src/lib/prisma");
  try {
    await prisma.$queryRaw`SELECT 1`;
  } catch {
    t.skip("no isolated test database");
    return;
  }
  const svc = await import("../src/lib/reader-v6/service");
  const { processAttendanceIntent } = await import("../src/lib/attendance-core");
  const membersRoute = await import("../src/app/api/hardware/v6/members/route");
  const journalRoute = await import("../src/app/api/hardware/v6/journal/route");
  const heartbeatRoute = await import("../src/app/api/hardware/v6/heartbeat/route");
  const keyRoute = await import("../src/app/api/mobile/reader/key/route");
  const doorRoute = await import("../src/app/api/mobile/reader/door-code/route");

  const tag = `v6t${Date.now()}`;
  const librarian = await prisma.user.create({ data: { name: "Lib Rarian", username: `${tag}_lib`, role: "LIBRARIAN" } });
  const library = await prisma.library.create({ data: { name: "V6 Test Library", address: "Test", librarianId: librarian.id } });
  const otherLibrary = await prisma.library.create({ data: { name: "Other Library", address: "Test", librarianId: librarian.id } });
  const plan = await prisma.plan.create({ data: { libraryId: library.id, name: "Monthly", type: "FIXED", validityDays: 30, price: 1000 } });
  const relay = await prisma.relay.create({ data: { libraryId: library.id, nfcTagId: `${tag}_nfc`, bleReaderId: `${tag}_ble` } });
  const riya = await prisma.user.create({ data: { name: "Riya Sharma", username: `${tag}_riya` } });
  const noKey = await prisma.user.create({ data: { name: "No Key", username: `${tag}_nokey` } });
  const lapsed = await prisma.user.create({ data: { name: "Lapsed Plan", username: `${tag}_lapsed` } });
  const now = Date.now();
  const book = (studentId: string, startOffsetDays: number, endOffsetDays: number, libraryId = library.id, status = "CONFIRMED") =>
    prisma.booking.create({
      data: {
        studentId, libraryId, planId: plan.id, status: status as never,
        startTime: new Date(now + startOffsetDays * 86_400_000), endTime: new Date(now + endOffsetDays * 86_400_000),
      },
    });
  await book(riya.id, -1, 29);
  await book(riya.id, 29, 59); // renewal: merged into one member, widest validity
  await book(noKey.id, -1, 29);
  await book(lapsed.id, -40, -10);

  const riyaKey = await svc.issueMemberKey(riya.id);
  const lapsedKey = await svc.issueMemberKey(lapsed.id);
  assert.ok(riyaKey.memberNumber >= 1 && riyaKey.memberKey.length === 32);
  const rotated = await svc.issueMemberKey(riya.id);
  assert.equal(rotated.memberNumber, riyaKey.memberNumber, "number never changes");
  assert.equal(rotated.keyVersion, riyaKey.keyVersion + 1);
  assert.notDeepEqual(rotated.memberKey, riyaKey.memberKey);
  // Concurrent first issue for one user: both succeed, one number.
  const twin = await prisma.user.create({ data: { name: "Twin", username: `${tag}_twin` } });
  const [a, b] = await Promise.all([svc.issueMemberKey(twin.id), svc.issueMemberKey(twin.id)]);
  assert.equal(a.memberNumber, b.memberNumber);
  void lapsedKey;

  // Stored key is sealed, never plain.
  const stored = await prisma.readerMemberCredential.findUniqueOrThrow({ where: { userId: riya.id } });
  assert.ok(!Buffer.from(stored.keySealed).includes(rotated.memberKey));

  const prov = await svc.provisionReader(relay.id);
  assert.ok(prov && prov.epoch === 1);
  const token = deriveApiToken(prov!.readerSecret).toString("base64url");
  const cred = await prisma.readerV6Credential.findUniqueOrThrow({ where: { relayId: relay.id } });
  assert.deepEqual(Buffer.from(cred.apiTokenHash), tokenHash(deriveApiToken(prov!.readerSecret)));
  const base = "https://test.local";
  const auth = (tok = token) => ({ authorization: `FXReader ${tok}`, "x-reader-id": relay.id });

  // Auth: missing, malformed, wrong token, the shared hardware key.
  for (const h of [{}, { authorization: "Bearer x" }, { authorization: `FXReader ${Buffer.alloc(32).toString("base64url")}` }]) {
    const r = await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: h }));
    assert.equal(r.status, 401);
  }

  // Member list: Riya only (No Key has no key, Lapsed has no current booking).
  const r1 = await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: auth() }));
  assert.equal(r1.status, 200);
  const body = Buffer.from(await r1.arrayBuffer());
  assert.equal(r1.headers.get("x-fx-count"), "1");
  const syncKey = deriveSyncMacKey(prov!.readerSecret);
  assert.equal(r1.headers.get("x-fx-sync-mac"), createHmac("sha256", syncKey).update(body).digest("hex"));
  assert.equal(body.readUInt32BE(SNAPSHOT_HEADER_LEN), riyaKey.memberNumber);
  const lmk = body.subarray(SNAPSHOT_HEADER_LEN + 4, SNAPSHOT_HEADER_LEN + 36);
  assert.deepEqual(lmk, deriveLibraryMemberKey(rotated.memberKey, library.id), "the current key, derived for this library");
  assert.equal(body[SNAPSHOT_HEADER_LEN + 44], 0, "not inside yet");
  const validUntil = body.readUInt32BE(SNAPSHOT_HEADER_LEN + 40);
  assert.ok(validUntil > Math.floor(now / 1000) + 58 * 86_400, "renewal merged");
  // Unchanged list: 304.
  const r2 = await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: { ...auth(), "if-none-match": r1.headers.get("etag")! } }));
  assert.equal(r2.status, 304);

  // Journal: an accept, a denial, an unknown member.
  const t0 = Math.floor(now / 1000) - 120;
  const entry = (seq: number, result: number, member = riyaKey.memberNumber, at = t0 + seq) =>
    ({ seq, result, method: 1, member, phoneTime: at, readerTime: at, clockTrusted: true, rssi: -60 });
  const post = (entries: unknown[], tok = token) =>
    journalRoute.POST(new Request(`${base}/api/hardware/v6/journal`, { method: "POST", headers: { ...auth(tok), "content-type": "application/json" }, body: JSON.stringify({ entries }) }));
  const j1 = await post([entry(1, RESULT.AcceptedIn), entry(2, RESULT.Replay), entry(3, RESULT.AcceptedIn, 16_000_000)]);
  assert.equal(j1.status, 200);
  const j1b = await j1.json();
  assert.equal(j1b.ackSeq, 3);
  assert.equal(j1b.stored, 3);
  const logs = await prisma.checkinLog.findMany({ where: { studentId: riya.id, libraryId: library.id } });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].status, "CHECK_IN");
  assert.equal(logs[0].isOfflineSync, true);
  assert.equal(Math.floor(logs[0].timestamp.getTime() / 1000), t0 + 1, "reader time kept");
  const outcomes = await prisma.readerJournalEntry.findMany({ where: { relayId: relay.id }, orderBy: { seq: "asc" } });
  assert.deepEqual(outcomes.map(o => o.attendanceOutcome), ["CHECK_IN", "NOT_ATTENDANCE", "UNKNOWN_MEMBER"]);
  const relayAfter = await prisma.relay.findUniqueOrThrow({ where: { id: relay.id } });
  assert.equal(relayAfter.pendingCommand, null, "offline sync never queues a door command");

  // Resend of the same batch (lost ack): nothing doubles.
  const j2 = await (await post([entry(1, RESULT.AcceptedIn), entry(2, RESULT.Replay), entry(3, RESULT.AcceptedIn, 16_000_000)])).json();
  assert.equal(j2.stored, 0);
  assert.equal(j2.ackSeq, 3);
  assert.equal(await prisma.checkinLog.count({ where: { studentId: riya.id } }), 1);

  // A refused accept (out while the server thinks... in -> fine; then a second IN) is recorded, not blocking.
  const j3 = await (await post([entry(4, RESULT.AcceptedIn), entry(5, RESULT.AcceptedOut)])).json();
  assert.equal(j3.ackSeq, 5);
  const o45 = await prisma.readerJournalEntry.findMany({ where: { relayId: relay.id, seq: { in: [BigInt(4), BigInt(5)] } }, orderBy: { seq: "asc" } });
  assert.notEqual(o45[0].attendanceOutcome, null);
  assert.notEqual(o45[0].attendanceOutcome, "CHECK_IN", "double check-in refused by the attendance rules");
  assert.equal(o45[1].attendanceOutcome, "CHECK_OUT");

  // Bad body: refused whole, nothing stored.
  const bad = await post([entry(6, RESULT.AcceptedIn), { ...entry(7, RESULT.AcceptedIn), rssi: 999 }]);
  assert.equal(bad.status, 400);
  assert.equal(await prisma.readerJournalEntry.count({ where: { relayId: relay.id, seq: BigInt(6) } }), 0);

  // Member list now carries the ack, and Riya is out.
  const r3 = Buffer.from(await (await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: auth() }))).arrayBuffer());
  assert.equal(r3.readUInt32BE(12), 5, "journalSeq = ack");
  assert.equal(r3[SNAPSHOT_HEADER_LEN + 44], 0);

  // Heartbeat returns config; relay marked seen.
  await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { flags: 5, rssiMin: -80 } });
  const hb = await heartbeatRoute.POST(new Request(`${base}/api/hardware/v6/heartbeat`, {
    method: "POST", headers: { ...auth(), "content-type": "application/json" },
    body: JSON.stringify({ firmware: "v6.0.0-test", stats: { heap: 120000, adverts: 55, "bad key!": 1, nested: { x: 1 } } }),
  }));
  const hbb = await hb.json();
  assert.equal(hbb.flags, 5);
  assert.equal(hbb.rssiMin, -80);
  assert.equal(hbb.ackSeq, 5);
  const credAfter = await prisma.readerV6Credential.findUniqueOrThrow({ where: { relayId: relay.id } });
  assert.deepEqual(credAfter.lastHeartbeat, { heap: 120000, adverts: 55 });
  assert.equal(credAfter.firmware, "v6.0.0-test");

  // Stored but not yet processed accepts (a batch bigger than one request drains): the member
  // list's journalSeq stays below them, so the reader keeps replaying them; the heartbeat drains.
  const pending = Array.from({ length: 44 }, (_, i) => entry(6 + i, i % 2 === 0 ? RESULT.AcceptedIn : RESULT.AcceptedOut));
  await prisma.readerJournalEntry.createMany({
    data: pending.map(e => ({
      relayId: relay.id, epoch: 1, seq: BigInt(e.seq), result: e.result, method: e.method, memberNumber: e.member,
      phoneTime: BigInt(e.phoneTime), readerTime: BigInt(e.readerTime), clockTrusted: e.clockTrusted, rssi: e.rssi,
    })),
  });
  await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { ackSeq: BigInt(49) } });
  const rPending = Buffer.from(await (await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: auth() }))).arrayBuffer());
  assert.equal(rPending.readUInt32BE(12), 5, "journalSeq below the oldest unprocessed accept");
  for (let i = 0; i < 3; i++) {
    await heartbeatRoute.POST(new Request(`${base}/api/hardware/v6/heartbeat`, { method: "POST", headers: { ...auth(), "content-type": "application/json" }, body: "{}" }));
  }
  assert.equal(await prisma.readerJournalEntry.count({ where: { relayId: relay.id, attendanceOutcome: null } }), 0, "heartbeat drained them");
  const rDrained = Buffer.from(await (await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: auth() }))).arrayBuffer());
  assert.equal(rDrained.readUInt32BE(12), 49, "journalSeq = ack once applied");
  assert.equal(rDrained[SNAPSHOT_HEADER_LEN + 44], 0, "last of them was an out");

  // Door code via the service path (the route needs a Firebase user; see the 401 check below).
  await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { flags: 7 } });
  const keyed = await svc.readerCodeKey(relay.id);
  assert.ok(keyed);
  assert.deepEqual(keyed!.codeKey, deriveCodeKey(prov!.readerSecret));
  assert.equal(await svc.nextActionFor(riya.id, library.id), "CHECK_IN");
  const store = new svc.PrismaDoorCodeStore();
  const code = doorCode(keyed!.codeKey, Math.floor(Date.now() / 1000));
  const first = await checkDoorCode({ store, memberId: riya.id, readerId: relay.id, codeKey: keyed!.codeKey, typed: code, nowMs: Date.now() });
  assert.equal(first.ok, true);
  const second = await checkDoorCode({ store, memberId: riya.id, readerId: relay.id, codeKey: keyed!.codeKey, typed: code, nowMs: Date.now() });
  assert.equal(!second.ok && second.reason, "already_used", "unique claim is the atomic gate");

  // The whole door-code flow (what the app route calls): check-in, no door command queued,
  // a retry of the same code answers the same success, a wrong code is counted.
  await prisma.relay.update({ where: { id: relay.id }, data: { pendingCommand: null } });
  const later = Date.now() + 60_000;
  const code2 = doorCode(keyed!.codeKey, Math.floor(later / 1000));
  const dc1 = await svc.doorCodeCheckIn(riya.id, relay.bleReaderId!, code2, later);
  assert.deepEqual(dc1, { ok: true, status: "CHECK_IN" });
  assert.equal((await prisma.relay.findUniqueOrThrow({ where: { id: relay.id } })).pendingCommand, null, "openDoor: false");
  const dc2 = await svc.doorCodeCheckIn(riya.id, relay.id, code2, later);
  assert.deepEqual(dc2, { ok: true, status: "CHECK_IN", repeated: true }, "lost response, retried");
  assert.equal(await prisma.checkinLog.count({ where: { studentId: riya.id, eventId: { startsWith: `v6code:${relay.id}:` } } }), 1);
  const wrong = code2 === "000000" ? "111111" : "000000";
  assert.equal((await svc.doorCodeCheckIn(riya.id, relay.id, wrong, later)).ok, false);
  assert.equal(await prisma.doorCodeFailure.count({ where: { userId: riya.id } }), 1);
  assert.deepEqual(await svc.doorCodeCheckIn(riya.id, "no-such-reader", code2, later), { ok: false, reason: "unknown_reader", httpStatus: 404 });
  // Default openDoor (a live tap) still queues the command: the flag changes nothing else.
  const live = await processAttendanceIntent({ studentId: riya.id, libraryId: library.id, doorId: relay.id, relayId: relay.id, action: "CHECK_OUT", method: "TEST", eventId: `${tag}_live` });
  assert.equal(live.success, true);
  assert.equal((await prisma.relay.findUniqueOrThrow({ where: { id: relay.id } })).pendingCommand, "open_out");
  await prisma.relay.update({ where: { id: relay.id }, data: { pendingCommand: null } });
  // Door code switched off by flags: no key handed out.
  await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { flags: 6 } });
  assert.equal(await svc.readerCodeKey(relay.id), null);

  // Desk code (librarian screen, no reader): created once, same rules, no relay touched.
  {
    const relaysBefore = await prisma.relay.count();
    const t0 = Date.now() + 120_000;
    const shown = await svc.currentDeskCode(library.id, t0);
    assert.ok(shown && /^\d{6}$/.test(shown.code) && shown.reader === `desk:${library.id}`);
    assert.ok(shown!.expiresAtMs > t0 && shown!.expiresAtMs - t0 <= 30_000);
    const [again] = await Promise.all([svc.currentDeskCode(library.id, t0), svc.currentDeskCode(library.id, t0)]);
    assert.equal(again!.code, shown!.code, "one key per library, race-safe");
    assert.equal(await prisma.libraryDeskCode.count({ where: { libraryId: library.id } }), 1);
    assert.equal(await prisma.relay.count(), relaysBefore, "no placeholder relay");
    const inside = await svc.doorCodeCheckIn(riya.id, shown!.reader, shown!.code, t0);
    assert.deepEqual(inside, { ok: true, status: "CHECK_IN" });
    const log = await prisma.checkinLog.findFirstOrThrow({ where: { eventId: { startsWith: `v6desk:${library.id}:${riya.id}:` } } });
    assert.equal(log.relayId, null);
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, shown!.reader, shown!.code, t0), { ok: true, status: "CHECK_IN", repeated: true });
    // The same code scanned again later (not a double scan) checks the member out, once.
    await prisma.checkinLog.update({ where: { id: log.id }, data: { timestamp: new Date(Date.now() - 20_000) } });
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, shown!.reader, shown!.code, t0), { ok: true, status: "CHECK_OUT" }, "same code toggles out");
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, shown!.reader, shown!.code, t0), { ok: true, status: "CHECK_OUT", repeated: true }, "double scan is not a new action");
    const next = await svc.currentDeskCode(library.id, t0 + 30_000);
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, next!.reader, next!.code, t0 + 30_000), { ok: true, status: "CHECK_IN" }, "next code toggles back in");
    // Previous step's code is still accepted (clock skew) but not one two steps old.
    const old = await svc.currentDeskCode(library.id, t0 - 60_000);
    if (old!.code !== shown!.code && old!.code !== next!.code) {
      assert.equal((await svc.doorCodeCheckIn(riya.id, shown!.reader, old!.code, t0 + 30_000)).ok, false);
    }
    // A library with no desk key, and a member without a plan there.
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, `desk:${otherLibrary.id}`, "123456", t0), { ok: false, reason: "unknown_reader", httpStatus: 404 });
    const other = await svc.currentDeskCode(otherLibrary.id, t0);
    const noPlan = await svc.doorCodeCheckIn(riya.id, other!.reader, other!.code, t0);
    assert.equal(!noPlan.ok && noPlan.reason, "NO_ACTIVE_PLAN");
    assert.deepEqual(await svc.doorCodeCheckIn(riya.id, "desk:../../x", "123456", t0), { ok: false, reason: "unknown_reader", httpStatus: 404 });
    // Switched off: no code shown, none accepted.
    await prisma.libraryDeskCode.update({ where: { libraryId: library.id }, data: { enabled: false } });
    assert.equal(await svc.currentDeskCode(library.id, t0), null);
    assert.equal((await svc.doorCodeCheckIn(riya.id, `desk:${library.id}`, shown!.code, t0)).ok, false);
  }

  // Printed QR (fixed token): toggles in/out, double scans and races record one change,
  // a check-in left open from an earlier day is closed first, Replace QR kills old copies.
  {
    await prisma.libraryDeskCode.update({ where: { libraryId: library.id }, data: { enabled: true } });
    const reader = `desk:${library.id}`;
    // Moves all of the member's logs at this library into the past, as if time had passed.
    const age = (seconds: number) =>
      prisma.$executeRaw`UPDATE "CheckinLog" SET "timestamp" = "timestamp" - make_interval(secs => ${seconds}) WHERE "studentId" = ${riya.id} AND "libraryId" = ${library.id}`;
    const latest = () => prisma.checkinLog.findFirstOrThrow({ where: { studentId: riya.id, libraryId: library.id }, orderBy: { timestamp: "desc" } });
    const posterLogs = () => prisma.checkinLog.count({ where: { studentId: riya.id, eventId: { startsWith: `v6poster:${library.id}:` } } });

    const qr = await svc.currentPosterQr(library.id);
    assert.ok(qr && /^[A-Za-z0-9_-]{24}$/.test(qr.token) && qr.reader === reader);
    assert.ok(qr!.url.includes(`/qr/checkin?r=${encodeURIComponent(reader)}&s=${qr!.token}`));
    assert.equal((await svc.currentPosterQr(library.id))!.token, qr!.token, "fixed until replaced");

    await age(120);
    const before = (await latest()).status;
    const flipped = before === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, qr!.token), { ok: true, status: flipped });
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, qr!.token), { ok: true, status: flipped, repeated: true }, "double scan changes nothing");
    assert.equal(await posterLogs(), 1);

    // Three scans at the same moment: exactly one change, every scan reports the same state.
    await age(120);
    const back = flipped === "CHECK_IN" ? "CHECK_OUT" : "CHECK_IN";
    const burst = await Promise.all([1, 2, 3].map(() => svc.posterCheckIn(riya.id, reader, qr!.token)));
    for (const r of burst) assert.ok(r.ok && r.status === back, `burst: ${JSON.stringify(r)}`);
    assert.equal(await posterLogs(), 2, "one change for three simultaneous scans");

    // Make sure the member is inside, then pretend that check-in was yesterday and never closed.
    await age(120);
    if ((await latest()).status !== "CHECK_IN") assert.equal((await svc.posterCheckIn(riya.id, reader, qr!.token)).ok, true);
    assert.equal((await latest()).status, "CHECK_IN");
    await age(36 * 3600);
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, qr!.token), { ok: true, status: "CHECK_IN" }, "next day: arrival, not a check-out");
    assert.equal(await prisma.checkinLog.count({ where: { eventId: { endsWith: ":STALE_OUT" }, studentId: riya.id } }), 1);

    // Bad input, another library without a plan, Replace QR, switched off.
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, "x".repeat(24)), { ok: false, reason: "poster_replaced", httpStatus: 403 });
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, "short"), { ok: false, reason: "malformed", httpStatus: 400 });
    assert.deepEqual(await svc.posterCheckIn(riya.id, "desk:../../x", qr!.token), { ok: false, reason: "unknown_reader", httpStatus: 404 });
    assert.deepEqual(await svc.posterCheckIn(riya.id, relay.id, qr!.token), { ok: false, reason: "unknown_reader", httpStatus: 404 });
    const otherQr = await svc.currentPosterQr(otherLibrary.id);
    const noPlan = await svc.posterCheckIn(riya.id, otherQr!.reader, otherQr!.token);
    assert.equal(!noPlan.ok && noPlan.reason, "NO_ACTIVE_PLAN");
    assert.equal((await svc.posterCheckIn(riya.id, otherQr!.reader, qr!.token)).ok, false, "one library's QR doesn't work at another");
    await svc.replaceDeskKey(library.id);
    const fresh = await svc.currentPosterQr(library.id);
    assert.notEqual(fresh!.token, qr!.token);
    await age(120);
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, qr!.token), { ok: false, reason: "poster_replaced", httpStatus: 403 }, "old print stops working");
    assert.equal((await svc.posterCheckIn(riya.id, reader, fresh!.token)).ok, true);
    await prisma.libraryDeskCode.update({ where: { libraryId: library.id }, data: { enabled: false } });
    assert.equal(await svc.currentPosterQr(library.id), null);
    assert.deepEqual(await svc.posterCheckIn(riya.id, reader, fresh!.token), { ok: false, reason: "unknown_reader", httpStatus: 404 });
  }

  // App routes without a Firebase user: 401, nothing issued.
  const k401 = await keyRoute.POST(new Request(`${base}/api/mobile/reader/key`, { method: "POST" }));
  assert.equal(k401.status, 401);
  const d401 = await doorRoute.POST(new Request(`${base}/api/mobile/reader/door-code`, { method: "POST", body: JSON.stringify({ reader: relay.id, code: "123456" }) }));
  assert.equal(d401.status, 401);

  // Firmware updates: upload (verified), target, offer in the heartbeat, download, give-up, yank.
  {
    const firmwareRoute = await import("../src/app/api/hardware/v6/firmware/route");
    const k = testReleaseKey();
    const saved = process.env.READER_V6_FW_PUBKEY;
    delete process.env.READER_V6_FW_PUBKEY;
    const fwCode = 900000 + (Date.now() % 90000); // unique per run; the shared test DB keeps rows
    const img = k.image(fwCode, "6.9.0-t", 8192);
    const sig = k.signImage(img);
    const noKey = await svc.addFirmwareRelease(img, sig, null, librarian.id);
    assert.ok(!noKey.ok && noKey.status === 503, "no public key configured: refuse, never accept unsigned");
    process.env.READER_V6_FW_PUBKEY = k.pointHex;
    try {
      const bad = Buffer.from(sig);
      bad[5] ^= 1;
      const r0 = await svc.addFirmwareRelease(img, bad, null, librarian.id);
      assert.ok(!r0.ok && r0.status === 400);
      const r1 = await svc.addFirmwareRelease(img, sig, "test build", librarian.id);
      assert.ok(r1.ok && r1.created && r1.code === fwCode);
      const r2 = await svc.addFirmwareRelease(img, sig, null, librarian.id);
      assert.ok(r2.ok && !r2.created, "same image again: no-op");
      const other = k.image(fwCode, "6.9.0-t", 8192, 0x33);
      const r3 = await svc.addFirmwareRelease(other, k.signImage(other), null, librarian.id);
      assert.ok(!r3.ok && r3.status === 409, "a code is never reused for a different image");

      const beat = async (stats: Record<string, number>) =>
        (await heartbeatRoute.POST(new Request(`${base}/api/hardware/v6/heartbeat`, {
          method: "POST", headers: { ...auth(), "content-type": "application/json" },
          body: JSON.stringify({ firmware: "6.0.0", stats }),
        }))).json();
      const download = (code: number) => firmwareRoute.GET(new Request(`${base}/api/hardware/v6/firmware?code=${code}`, { headers: auth() }));

      assert.equal((await beat({ fwCode: 1, otaFailedCode: 0, otaFailedAttempts: 0 })).otaCode, undefined, "no target yet");
      assert.equal((await download(fwCode)).status, 404, "not offered: no download");
      const t = await svc.setFirmwareTarget(fwCode, [relay.id]);
      assert.ok(t.ok && t.updated === 1);
      await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { firmwareCode: null } });
      assert.equal((await beat({})).otaCode, undefined, "a reader that never said its code gets no offer");
      assert.equal((await beat({ otaFailedCode: 0 })).otaCode, undefined);
      const offer = await beat({ fwCode: 1, otaFailedCode: 0, otaFailedAttempts: 0 });
      assert.equal(offer.otaCode, fwCode);
      assert.equal(offer.otaVersion, "6.9.0-t");
      assert.equal(offer.otaSize, 8192);
      assert.equal(offer.otaSha256, createHash("sha256").update(img).digest("hex"));
      assert.equal(offer.otaSig, sig.toString("hex"));
      assert.ok(typeof offer.flags === "number" && typeof offer.ackSeq === "number", "config still in the answer");
      const dl = await download(fwCode);
      assert.equal(dl.status, 200);
      assert.equal(dl.headers.get("content-length"), "8192");
      assert.deepEqual(Buffer.from(await dl.arrayBuffer()), img);
      assert.equal((await download(fwCode + 1)).status, 404, "only the reader's own target");
      assert.equal((await firmwareRoute.GET(new Request(`${base}/api/hardware/v6/firmware?code=abc`, { headers: auth() }))).status, 400);
      assert.equal((await firmwareRoute.GET(new Request(`${base}/api/hardware/v6/firmware?code=${fwCode}`))).status, 401);

      assert.equal((await beat({ fwCode: 1, otaFailedCode: fwCode, otaFailedAttempts: 2 })).otaCode, fwCode, "retry after a failed check");
      assert.equal((await beat({ fwCode: 1, otaFailedCode: fwCode, otaFailedAttempts: 3 })).otaCode, undefined, "gave up, like the reader");
      const st = await svc.firmwareStatus();
      assert.equal(st.readers.find(r => r.relayId === relay.id)?.state, "gave-up");
      assert.ok(st.releases.some(r => r.versionCode === fwCode && !("image" in r)));
      assert.equal((await beat({ fwCode, otaFailedCode: 0, otaFailedAttempts: 0 })).otaCode, undefined, "installed: nothing to offer");
      assert.equal((await svc.firmwareStatus()).readers.find(r => r.relayId === relay.id)?.state, "up-to-date");

      await prisma.readerV6Credential.update({ where: { relayId: relay.id }, data: { firmwareCode: 1 } });
      assert.equal((await beat({ fwCode: 1, otaFailedCode: 0 })).otaCode, fwCode);
      const y = await svc.yankFirmwareRelease(fwCode);
      assert.ok(y.found && y.untargeted === 1);
      assert.equal((await beat({ fwCode: 1 })).otaCode, undefined, "yanked: never offered");
      assert.equal((await download(fwCode)).status, 404);
      const again = await svc.setFirmwareTarget(fwCode, "all");
      assert.ok(!again.ok && again.status === 409, "cannot target a yanked release");
      assert.equal((await svc.yankFirmwareRelease(1)).found, false);
      const missing = await svc.setFirmwareTarget(1, [relay.id]);
      assert.ok(!missing.ok && missing.status === 404);
    } finally {
      if (saved === undefined) delete process.env.READER_V6_FW_PUBKEY;
      else process.env.READER_V6_FW_PUBKEY = saved;
    }
  }

  // Relay moved to another library: its credential stops working until re-provisioned.
  await prisma.relay.update({ where: { id: relay.id }, data: { libraryId: otherLibrary.id } });
  assert.equal((await membersRoute.GET(new Request(`${base}/api/hardware/v6/members`, { headers: auth() }))).status, 401);
  await prisma.relay.update({ where: { id: relay.id }, data: { libraryId: library.id } });

  // Re-provision (new hardware): old token dead, new epoch, seq 1 is new data, not a duplicate.
  const prov2 = await svc.provisionReader(relay.id);
  assert.equal(prov2!.epoch, 2);
  assert.equal((await post([entry(1, RESULT.AcceptedIn)])).status, 401, "old token revoked by re-provisioning");
  const token2 = deriveApiToken(prov2!.readerSecret).toString("base64url");
  const j4 = await (await post([entry(1, RESULT.AlreadyIn)], token2)).json();
  assert.equal(j4.stored, 1);
  assert.equal(j4.ackSeq, 1);

  // Revoke.
  assert.equal(await svc.revokeReader(relay.id), true);
  assert.equal((await post([entry(2, RESULT.AlreadyIn)], token2)).status, 401);

  // RLS is on for every new table (anon/authenticated get nothing on Supabase).
  const rls = await prisma.$queryRaw<{ relname: string; relrowsecurity: boolean }[]>`
    SELECT relname, relrowsecurity FROM pg_class
    WHERE relname IN ('ReaderV6Credential','ReaderMemberCredential','ReaderJournalEntry','DoorCodeFailure','DoorCodeClaim','ReaderFirmwareRelease')`;
  assert.equal(rls.length, 6);
  assert.ok(rls.every(r => r.relrowsecurity));

  await prisma.$disconnect();
});
