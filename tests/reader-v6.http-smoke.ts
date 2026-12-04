// Real-HTTP smoke test for the v6 reader endpoints: the requests go through `next start`,
// the middleware (rate limiter, CSRF exemption) and the route handlers, exactly as a
// reader's would. reader-v6.test.ts calls the handlers directly and skips all of that.
//
// Local only. Start the app against the isolated test database first, with the same
// TEST-ONLY READER_V6_KEK in both shells:
//   DATABASE_URL=<local test db> DIRECT_URL=<same> READER_V6_KEK=<test kek> npx next start -p 3100
//   DATABASE_URL=<same> READER_V6_KEK=<same> FXV6_BASE=http://127.0.0.1:3100 npx tsx tests/reader-v6.http-smoke.ts
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";

const db = process.env.DATABASE_URL ?? "";
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(db).hostname)) throw new Error("refusing: DATABASE_URL is not a local database");
const base = process.env.FXV6_BASE ?? "http://127.0.0.1:3100";
if (!["localhost", "127.0.0.1"].includes(new URL(base).hostname)) throw new Error("refusing: FXV6_BASE is not local");

async function main() {
  const { default: prisma } = await import("../src/lib/prisma");
  const svc = await import("../src/lib/reader-v6/service");
  const { deriveApiToken, deriveSyncMacKey } = await import("../src/lib/reader-v6/keys");

  const tag = `v6http${Date.now()}`;
  const librarian = await prisma.user.create({ data: { name: "Smoke Lib", username: `${tag}_lib`, role: "LIBRARIAN" } });
  const library = await prisma.library.create({ data: { name: "Smoke Library", address: "Test", librarianId: librarian.id } });
  const relay = await prisma.relay.create({ data: { libraryId: library.id, nfcTagId: `${tag}_nfc`, bleReaderId: `${tag}_ble` } });
  const prov = (await svc.provisionReader(relay.id))!;
  const token = deriveApiToken(prov.readerSecret).toString("base64url");
  const syncKey = deriveSyncMacKey(prov.readerSecret);
  const h = (extra: Record<string, string> = {}) => ({ authorization: `FXReader ${token}`, "x-reader-id": relay.id, ...extra });
  const checks: string[] = [];
  const ok = (name: string) => checks.push(name);

  // Member list: MAC under the sync key, then 304 on the ETag.
  const m1 = await fetch(`${base}/api/hardware/v6/members`, { headers: h() });
  assert.equal(m1.status, 200, await m1.clone().text());
  const body = Buffer.from(await m1.arrayBuffer());
  assert.equal(m1.headers.get("x-fx-sync-mac"), createHmac("sha256", syncKey).update(body).digest("hex"));
  assert.equal(Number(m1.headers.get("content-length")), body.length);
  ok("members 200 with a valid X-FX-Sync-Mac");
  const m2 = await fetch(`${base}/api/hardware/v6/members`, { headers: h({ "if-none-match": m1.headers.get("etag")! }) });
  assert.equal(m2.status, 304);
  ok("members 304 on If-None-Match");
  assert.equal((await fetch(`${base}/api/hardware/v6/members`, { headers: { "x-reader-id": relay.id } })).status, 401);
  assert.equal((await fetch(`${base}/api/hardware/v6/members`, { headers: { authorization: `FXReader ${"A".repeat(43)}` } })).status, 401);
  ok("members 401 without or with a wrong token");

  // Journal: the reader's exact batch JSON (host-tests kBatchVector), twice (idempotent).
  const batch =
    '{"entries":[{"seq":41,"result":1,"method":1,"member":1234,"phoneTime":1764400000,"readerTime":1764400001,"clockTrusted":true,"rssi":-61},' +
    '{"seq":43,"result":16,"method":2,"member":7,"phoneTime":0,"readerTime":1764400050,"clockTrusted":false,"rssi":-128},' +
    '{"seq":44,"result":20,"method":2,"member":0,"phoneTime":0,"readerTime":4294967295,"clockTrusted":true,"rssi":127}]}';
  // No Origin header, like the reader: the CSRF check must not apply to hardware routes.
  const j1 = await fetch(`${base}/api/hardware/v6/journal`, { method: "POST", headers: h({ "content-type": "application/json" }), body: batch });
  const j1b = await j1.json();
  assert.equal(j1.status, 200, JSON.stringify(j1b));
  assert.equal(j1b.stored, 3);
  const j2b = await (await fetch(`${base}/api/hardware/v6/journal`, { method: "POST", headers: h({ "content-type": "application/json" }), body: batch })).json();
  assert.equal(j2b.stored, 0);
  assert.equal(j2b.ackSeq, j1b.ackSeq);
  ok(`journal stores the reader's batch once (ack ${j1b.ackSeq}), no CSRF block`);

  // Heartbeat with the reader's own field names, then an OTA offer and the download.
  const beat = async (stats: Record<string, number>) => {
    const r = await fetch(`${base}/api/hardware/v6/heartbeat`, {
      method: "POST", headers: h({ "content-type": "application/json" }),
      body: JSON.stringify({ firmware: "6.0.0", stats: { fwCode: 1, queued: 0, otaFailedCode: 0, otaFailedAttempts: 0, ...stats } }),
    });
    assert.equal(r.status, 200);
    return r.json();
  };
  const hb = await beat({});
  assert.equal(typeof hb.serverTime, "number");
  assert.equal(hb.otaCode, undefined);
  ok("heartbeat 200, no offer without a target");

  const code = 800000 + (Date.now() % 90000);
  const image = Buffer.alloc(200_000, 0x42);
  image[0] = 0xe9;
  image.write(`FXV6FW|${code}|6.8.0-smoke|`, 64, "latin1");
  const sha = createHash("sha256").update(image).digest();
  // Stored directly: the signature check on upload is covered by reader-v6.test.ts.
  await prisma.readerFirmwareRelease.create({
    data: { versionCode: code, version: "6.8.0-smoke", size: image.length, sha256: new Uint8Array(sha), signature: new Uint8Array(64).fill(1), image: new Uint8Array(image) },
  });
  assert.equal((await fetch(`${base}/api/hardware/v6/firmware?code=${code}`, { headers: h() })).status, 404);
  await svc.setFirmwareTarget(code, [relay.id]);
  const offer = await beat({});
  assert.equal(offer.otaCode, code);
  assert.equal(offer.otaSha256, sha.toString("hex"));
  ok("heartbeat carries the offer once targeted");
  const dl = await fetch(`${base}/api/hardware/v6/firmware?code=${code}`, { headers: h() });
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get("content-length"), String(image.length));
  assert.ok(Buffer.from(await dl.arrayBuffer()).equals(image));
  ok(`firmware download over HTTP: ${image.length} bytes, Content-Length set`);

  await svc.yankFirmwareRelease(code);
  await svc.revokeReader(relay.id);
  assert.equal((await fetch(`${base}/api/hardware/v6/members`, { headers: h() })).status, 401);
  ok("revoked reader gets 401");
  await prisma.$disconnect();
  for (const c of checks) console.log(`ok - ${c}`);
  console.log(`# pass ${checks.length}`);
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
