#!/usr/bin/env node
// Puts reader firmware into public/firmware/ before a deploy from a Git checkout.
// The files are not in Git (the repo is public), so they are copied from the live
// site and checked against scripts/firmware-manifest.json. Exits non-zero if any file
// is missing or does not match, so a deploy can never silently drop reader firmware.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const base = (process.env.FIRMWARE_SOURCE_URL || 'https://www.focusx.in').replace(/\/$/, '');
const manifest = JSON.parse(await readFile(new URL('./firmware-manifest.json', import.meta.url), 'utf8'));
const dir = path.join(process.cwd(), 'public', 'firmware');
await mkdir(dir, { recursive: true });

const sha = (buf) => createHash('sha256').update(buf).digest('hex');
let failed = 0;
for (const f of manifest.files) {
  if (!/^[\w.-]+$/.test(f.name)) { console.error(`bad name ${f.name}`); failed++; continue; }
  const dest = path.join(dir, f.name);
  if (existsSync(dest) && sha(await readFile(dest)) === f.sha256) { console.log(`ok (local) ${f.name}`); continue; }
  const res = await fetch(`${base}/firmware/${f.name}`, { signal: AbortSignal.timeout(30000) });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok || buf.length !== f.size || sha(buf) !== f.sha256) {
    console.error(`FAILED ${f.name}: HTTP ${res.status}, ${buf.length} bytes, checksum ${buf.length ? sha(buf).slice(0, 12) : '-'}`);
    failed++;
    continue;
  }
  await writeFile(dest, buf);
  console.log(`ok (downloaded) ${f.name}`);
}
if (failed) { console.error(`${failed} firmware file(s) missing; do not deploy.`); process.exit(1); }
