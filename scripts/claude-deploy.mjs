#!/usr/bin/env node
/**
 * Production deploy used by the Claude cloud task (and usable by people).
 *
 *   VERCEL_TOKEN=... node scripts/claude-deploy.mjs [--check-path /dashboard/tickets ...] [--dry-run]
 *
 * 1. Refuses unless this is a clean, up-to-date checkout of origin/master.
 * 2. Refuses if the live site (www.focusx.in) may run code that is not in master.
 *    (Stamp: this script serves /deploy-stamp.json with the commit for its own deploys only;
 *    Vercel drops custom --meta keys. A stamp file is written for the deploy and then deleted.)
 *    Vercel does not reliably record uncommitted changes, so this script stamps its own
 *    deploys. A live deploy without that stamp was made some other
 *    way (for example `npx vercel deploy --prod` from a working folder) and may contain
 *    work that a deploy from master would silently remove. The owner can accept one
 *    such deploy after checking it: ALLOW_UNSTAMPED_LIVE=<that deployment id>.
 * 3. Puts reader firmware in place (scripts/fetch-live-firmware.mjs) and typechecks.
 * 4. Deploys with the Vercel CLI, then checks the health endpoint and any --check-path.
 * 5. If a check fails, rolls back to the deployment that was live before.
 * Exit codes: 0 deployed and healthy, 2 refused (nothing changed), 3 rolled back, 1 other error.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFileSync, rmSync } from 'node:fs';

const TEAM = process.env.VERCEL_ORG_ID || 'team_fQQGiU1AeWpL1F0R0rnXAMO6';
const PROJECT = process.env.VERCEL_PROJECT_ID || 'prj_MO4nUmuNzfLdeG5mAsTvoTXxsqqI';
const DOMAIN = 'www.focusx.in';
const STAMP_FILE = 'public/deploy-stamp.json';
const token = process.env.VERCEL_TOKEN;
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const checkPaths = ['/api/monitoring/health', ...args.flatMap((a, i) => (args[i - 1] === '--check-path' ? [a] : []))];

const log = (...m) => console.log('[deploy]', ...m);
const refuse = (msg) => { console.error(`[deploy] REFUSED: ${msg}`); process.exit(2); };
const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const run = (cmd, a, extraEnv = {}) => {
  const r = spawnSync(cmd, a, { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8', shell: process.platform === 'win32', env: { ...process.env, ...extraEnv } });
  if (r.status !== 0) throw new Error(`${cmd} ${a[0]} failed (${r.status})`);
  return r.stdout.trim();
};
async function vercelApi(path) {
  const res = await fetch(`https://api.vercel.com${path}${path.includes('?') ? '&' : '?'}teamId=${TEAM}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Vercel API ${path.split('?')[0]} answered ${res.status}`);
  return res.json();
}

if (!token) refuse('VERCEL_TOKEN is not set in this environment.');

// 1. Clean, current master.
git('fetch', '--quiet', 'origin', 'master');
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== 'master') refuse('not on branch master.');
if (git('status', '--porcelain', '--untracked-files=no')) refuse('the checkout has uncommitted changes.');
const head = git('rev-parse', 'HEAD');
if (head !== git('rev-parse', 'origin/master')) refuse('local master differs from origin/master; pull first.');

// 2. What is live, and is it all in master?
const alias = await vercelApi(`/v4/aliases/${DOMAIN}`);
const liveId = alias.deploymentId;
if (!liveId) refuse(`could not find the deployment behind ${DOMAIN}.`);
const live = await vercelApi(`/v13/deployments/${liveId}`);
const liveSha = live.meta?.githubCommitSha;
log(`live: ${liveId} (${live.url}), commit ${liveSha ?? 'unknown'}${live.meta?.gitDirty === '1' ? ', made with UNCOMMITTED changes' : ''}`);
if (live.meta?.gitDirty === '1') refuse('the live site was deployed from a folder with uncommitted changes. Commit that work to master first, or ask the owner.');
if (!liveSha) refuse('the live deployment has no commit recorded, so it may contain work that is not in GitHub. Ask the owner.');
// Vercel drops custom --meta keys, so this script's own deploys serve /deploy-stamp.json instead.
let stamp = null;
try {
  const r = await fetch(`https://${DOMAIN}/deploy-stamp.json?t=${Date.now()}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) });
  if (r.ok) stamp = await r.json();
} catch {}
const stamped = !!stamp && stamp.sha === liveSha;
log(stamped ? `live was deployed by this script (${stamp.deployedBy}, ${stamp.at}).` : 'live has no matching deploy stamp.');
if (!stamped && process.env.ALLOW_UNSTAMPED_LIVE !== liveId) {
  refuse(`the live deployment ${liveId} was not made by this script, so it may contain work that is not in master. ` +
    `The owner should check that master has everything that is live, then allow it once with ALLOW_UNSTAMPED_LIVE=${liveId}.`);
}
const contained = spawnSync('git', ['merge-base', '--is-ancestor', liveSha, head]).status === 0;
if (!contained) refuse(`the live commit ${liveSha.slice(0, 7)} is not part of master. Deploying would remove it. Ask the owner.`);
log(`master ${head.slice(0, 7)} contains the live commit; ${git('rev-list', '--count', `${liveSha}..${head}`)} new commit(s) to deploy.`);

// 3. Firmware and typecheck.
run('node', ['scripts/fetch-live-firmware.mjs']);
run('npx', ['tsc', '--noEmit']);
log('firmware present, typecheck passed.');
if (dryRun) { log('dry run: stopping before deploy.'); process.exit(0); }

// 4. Deploy.
const env = { VERCEL_ORG_ID: TEAM, VERCEL_PROJECT_ID: PROJECT };
const deployedBy = process.env.DEPLOYED_BY || 'claude-deploy';
// The stamp exists only for this deploy, so a later deploy from any working folder has none.
writeFileSync(STAMP_FILE, JSON.stringify({ sha: head, deployedBy, at: new Date().toISOString() }) + '\n');
let url;
try {
  url = run('npx', ['--yes', 'vercel@latest', 'deploy', '--prod', '--yes', '--token', token,
    '--meta', `githubCommitSha=${head}`, '--meta', 'githubCommitRef=master'], env).split('\n').pop();
} finally {
  rmSync(STAMP_FILE, { force: true });
}
log(`deployed: ${url}`);

// 5. Verify, roll back on failure.
async function healthy() {
  for (const p of checkPaths) {
    let ok = false;
    for (let i = 0; i < 6 && !ok; i++) {
      try {
        const r = await fetch(`https://${DOMAIN}${p}`, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
        ok = r.status < 500 && r.status !== 404;
        if (!ok) log(`check ${p}: HTTP ${r.status} (attempt ${i + 1})`);
      } catch (e) { log(`check ${p}: ${e.message} (attempt ${i + 1})`); }
      if (!ok) await new Promise((r) => setTimeout(r, 10000));
    }
    if (!ok) return p;
  }
  return null;
}
const failedPath = await healthy();
if (!failedPath) { log(`healthy: ${checkPaths.join(', ')}`); process.exit(0); }

console.error(`[deploy] check failed on ${failedPath}; rolling back to ${liveId}`);
try {
  run('npx', ['--yes', 'vercel@latest', 'rollback', liveId, '--yes', '--token', token], env);
  console.error('[deploy] ROLLED BACK. The previous version is live again.');
} catch (e) {
  console.error(`[deploy] ROLLBACK FAILED (${e.message}). Promote ${liveId} in Vercel now.`);
  process.exit(1);
}
process.exit(3);
