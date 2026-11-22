import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
let packagePath;
try { packagePath = require.resolve('@playwright/test/package.json'); }
catch { throw new Error('Browser release gate blocked: install @playwright/test and commit its lockfile before deploying'); }
const database = process.env.TEST_DATABASE_URL;
if (!database || !['127.0.0.1', 'localhost'].includes(new URL(database).hostname)) throw new Error('Browser tests require an isolated loopback TEST_DATABASE_URL');
process.env.DATABASE_URL = database; process.env.DIRECT_URL = database;
process.env.E2E_BASE_URL = 'http://127.0.0.1:3000';
fs.mkdirSync('scratch/e2e-auth', { recursive: true });
for (const role of ['STUDENT', 'STAFF']) {
  const key = `E2E_${role}_STATE`;
  if (!process.env[key] && process.env[`${key}_JSON`]) {
    const file = path.resolve(`scratch/e2e-auth/${role.toLowerCase()}.json`);
    JSON.parse(process.env[`${key}_JSON`]);
    fs.writeFileSync(file, process.env[`${key}_JSON`], { mode: 0o600 });
    process.env[key] = file;
  }
  if (!process.env[key] || !fs.existsSync(process.env[key]) || !process.env[`E2E_${role}_UID`]) throw new Error(`Dedicated Firebase test-project ${role.toLowerCase()} auth state and UID are required`);
}
const server = spawn(process.execPath, ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3000'], { env: process.env, stdio: 'inherit' });
try {
  let ready = false;
  for (let attempt = 0; attempt < 50; attempt++) {
    try { const response = await fetch('http://127.0.0.1:3000/login', { signal: AbortSignal.timeout(1000) }); if (response.ok) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 1000));
  }
  if (!ready) throw new Error('Isolated test app did not become ready');
  const cli = path.join(path.dirname(packagePath), 'cli.js');
  const child = spawn(process.execPath, [cli, 'test', '--config=e2e/playwright.config.mjs'], { env: process.env, stdio: 'inherit' });
  process.exitCode = await new Promise(resolve => { child.on('error', () => resolve(1)); child.on('exit', code => resolve(code ?? 1)); });
} finally { server.kill(); }
