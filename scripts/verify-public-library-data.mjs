const base = process.env.VERIFY_BASE_URL;
if (!base || !/^https?:\/\//.test(base)) throw new Error('Set VERIFY_BASE_URL to the deployment being verified');
const privateNames = ['wifiPassword', 'wifiSsid', 'adminNotes', 'passbookPhoto', 'paymentAccountId', 'bankAccountNumber', 'ifsc', 'payoutAccount'];
async function check(path, options = {}) {
  const response = await fetch(new URL(path, base), { ...options, redirect: 'manual', signal: AbortSignal.timeout(30000) });
  const text = await response.text();
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}; not verified`);
  for (const name of privateNames) if (text.includes(name)) throw new Error(`${path}: private field name ${name} found`);
  console.log(new Date().toISOString(), response.status, path, 'public boundary passed');
  return text;
}
const sitemap = await check('/sitemap.xml');
const ids = [...new Set([...sitemap.matchAll(/<loc>[^<]*\/library\/([^<]+)<\/loc>/g)].map(match => decodeURIComponent(match[1])))];
if (!ids.length) throw new Error('No library entries discovered; verification is incomplete');
for (const id of ids) {
  await check(`/library/${encodeURIComponent(id)}`);
  await check(`/api/library/dynamic-data?libraryId=${encodeURIComponent(id)}`);
  if (process.env.VERIFY_MOBILE_TOKEN) await check(`/api/mobile/library/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${process.env.VERIFY_MOBILE_TOKEN}` } });
}
if (!process.env.VERIFY_MOBILE_TOKEN) throw new Error('Library pages checked; mobile proof is blocked until VERIFY_MOBILE_TOKEN is supplied');
await check('/api/mobile/libraries', { headers: { authorization: `Bearer ${process.env.VERIFY_MOBILE_TOKEN}` } });
