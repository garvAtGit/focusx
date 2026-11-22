import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// No test process may inherit the production .env connection. CI must supply
// a disposable loopback/container database; it must never be a Supabase URL.
const database = process.env.TEST_DATABASE_URL;
if (!database) throw new Error('TEST_DATABASE_URL must identify an isolated test database');
const url = new URL(database);
if (!['localhost', '127.0.0.1', '[::1]', 'postgres'].includes(url.hostname)) {
  throw new Error('Refusing to run the full test suite against a non-local database');
}
const env = { ...process.env, NODE_ENV: 'test', CI_TEST: 'true', DATABASE_URL: database, DIRECT_URL: database,
  SUPABASE_SERVICE_ROLE_KEY: 'isolated-test-only', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'isolated-test-only',
  NEXT_PUBLIC_SUPABASE_URL: 'https://mock-fake-supabase.supabase.co',
  UPSTASH_REDIS_REST_URL: 'https://mock-fake-redis.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'isolated-test-only',
  MQTT_URL: '', MQTT_BROKER_URL: '', MQTT_USERNAME: '', MQTT_PASSWORD: '',
  RAZORPAY_KEY_ID: '', RAZORPAY_KEY_SECRET: '', SENTRY_AUTH_TOKEN: '',
};
function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(dir, entry.name);
    return entry.isDirectory() ? walk(file) : [file];
  });
}
const inventory = walk('tests');
const scripts = [...inventory.filter(file => /\.(ts|js)$/.test(file) && !file.endsWith('setup.ts')),
  ...walk('src').filter(file => file.split(path.sep).includes('__tests__') && /\.(test|spec)\.[tj]sx?$/.test(file))];
console.log(`Running ${scripts.length} JavaScript/TypeScript files plus firmware C++ tests. tests/setup.ts is preloaded in every worker.`);
const result = spawnSync(process.execPath, ['--import', 'tsx', '--import', './tests/setup.ts', '--test',
  '--test-concurrency=2', '--test-timeout=60000', ...scripts], { stdio: 'inherit', env });
let failed = result.status !== 0 || Boolean(result.error);
for (const file of inventory.filter(file => file.endsWith('.test.cpp'))) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'focusx-firmware-test-'));
  const output = path.join(temp, process.platform === 'win32' ? 'journal.exe' : 'journal');
  const compile = spawnSync('g++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', file, '-o', output], { stdio: 'inherit', env });
  if (compile.error || compile.status !== 0) { console.error(`Could not compile ${file}`); failed = true; }
  else if (spawnSync(output, [], { stdio: 'inherit', env, timeout: 60000 }).status !== 0) failed = true;
}
process.exitCode = failed ? 1 : 0;
