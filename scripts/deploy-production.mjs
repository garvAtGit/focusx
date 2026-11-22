// Called only by the CI job whose dependencies include all release checks.
import fs from 'node:fs';

if (process.env.GITHUB_REF !== 'refs/heads/master') throw new Error('Production deploys require master');
for (const name of ['VERCEL_TOKEN', 'VERCEL_TEAM_ID', 'VERCEL_PROJECT_ID', 'GITHUB_SHA', 'GITHUB_REPOSITORY_ID']) {
  if (!process.env[name]) throw new Error(`${name} is required`);
}
const teamId = process.env.VERCEL_TEAM_ID;
const projectId = process.env.VERCEL_PROJECT_ID;
const headers = { Authorization: `Bearer ${process.env.VERCEL_TOKEN}`, 'Content-Type': 'application/json' };
async function api(path, method = 'GET', body) {
  const response = await fetch(`https://api.vercel.com${path}${path.includes('?') ? '&' : '?'}teamId=${encodeURIComponent(teamId)}`, {
    method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Vercel ${method} failed: HTTP ${response.status}`);
  return response.json();
}
const alias = await api('/v4/aliases/www.focusx.in');
if (alias.projectId !== projectId) throw new Error('Cannot confirm that www.focusx.in belongs to the configured project; refusing deploy');
const previous = alias.deploymentId || alias.deployment?.id;
if (!previous) throw new Error('Cannot establish previous production deployment; refusing deploy');
fs.mkdirSync('release-artifacts', { recursive: true });
fs.writeFileSync('release-artifacts/rollback.json', JSON.stringify({ previousDeploymentId: previous, recordedAt: new Date().toISOString() }, null, 2));
console.log('Previous production deployment:', previous);
const deployment = await api('/v13/deployments', 'POST', {
  name: 'dashboard', project: projectId, target: 'production',
  gitSource: { type: 'github', repoId: process.env.GITHUB_REPOSITORY_ID, ref: process.env.GITHUB_SHA },
});
fs.writeFileSync('release-artifacts/deployment.json', JSON.stringify({ id: deployment.id, url: deployment.url, commit: process.env.GITHUB_SHA }, null, 2));
console.log('Created production deployment:', deployment.id, deployment.url);
for (let attempt = 0; attempt < 80; attempt++) {
  const state = await api(`/v13/deployments/${deployment.id}`);
  if (state.readyState === 'READY') { console.log('Production build ready:', deployment.id); process.exit(0); }
  if (['ERROR', 'CANCELED'].includes(state.readyState)) throw new Error(`Deployment ${state.readyState}`);
  await new Promise(resolve => setTimeout(resolve, 15000));
}
throw new Error('Deployment did not become ready before timeout');
