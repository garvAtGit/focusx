import { getSession } from '@/app/actions/auth-actions';
import prisma from '@/lib/prisma';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';

// Admin only: live health of booking, refunds and door readers, checked on every visit.
export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Service status | Admin Command Center',
  robots: { index: false, follow: false },
};

type State = 'operational' | 'degraded' | 'down' | 'unknown';
type Component = { name: string; detail: string; state: State };

const STATE_META: Record<State, { label: string; dot: string; text: string }> = {
  operational: { label: 'Operational', dot: 'bg-emerald-600', text: 'text-emerald-700' },
  degraded: { label: 'Degraded', dot: 'bg-amber-500', text: 'text-amber-700' },
  down: { label: 'Down', dot: 'bg-red-600', text: 'text-red-700' },
  unknown: { label: 'Not reporting', dot: 'bg-slate-400', text: 'text-slate-600' },
};

const minutes = (ms: number) => Math.round(ms / 60_000);

async function check(): Promise<Component[]> {
  const now = Date.now();
  let dbOk = true;
  let dbMs = 0;
  try {
    const t = Date.now();
    await prisma.$queryRaw`SELECT 1`;
    dbMs = Date.now() - t;
  } catch {
    dbOk = false;
  }
  if (!dbOk) {
    return [
      { name: 'Booking and accounts', detail: 'Our database is not responding.', state: 'down' },
      { name: 'Payments and refunds', detail: 'Unavailable while the database is down.', state: 'down' },
      { name: 'Live updates to door readers', detail: 'Unavailable while the database is down.', state: 'down' },
      { name: 'Door readers', detail: 'Unavailable while the database is down.', state: 'unknown' },
    ];
  }

  const [refund, outbox, readers, readersOnline] = await Promise.all([
    prisma.refundTask.findFirst({ where: { status: { in: ['PENDING', 'PROCESSING'] } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    prisma.realtimeOutbox.findFirst({ where: { isPublished: false, status: { in: ['PENDING', 'PROCESSING'] } }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } }),
    prisma.relay.count(),
    prisma.relay.count({ where: { lastSeenAt: { gte: new Date(now - 120_000) } } }),
  ]);

  const queue = (name: string, oldest: { createdAt: Date } | null, what: string): Component => {
    if (!oldest) return { name, detail: `No ${what} waiting.`, state: 'operational' };
    const age = now - oldest.createdAt.getTime();
    if (age <= 30 * 60_000) return { name, detail: `${what[0].toUpperCase()}${what.slice(1)} are going out normally.`, state: 'operational' };
    return { name, detail: `The oldest waiting item is ${minutes(age)} minutes old.`, state: age > 2 * 3_600_000 ? 'down' : 'degraded' };
  };

  return [
    { name: 'Booking and accounts', detail: dbMs > 2000 ? `Responding slowly (${dbMs} ms).` : 'Search, booking and sign-in are working.', state: dbMs > 2000 ? 'degraded' : 'operational' },
    queue('Payments and refunds', refund, 'refunds'),
    queue('Live updates to door readers', outbox, 'updates'),
    readers === 0
      ? { name: 'Door readers', detail: 'No door readers installed.', state: 'unknown' }
      : {
          name: 'Door readers',
          detail: `${readersOnline} of ${readers} readers checked in during the last 2 minutes.`,
          state: readersOnline === readers ? 'operational' : readersOnline === 0 ? 'down' : 'degraded',
        },
  ];
}

export default async function StatusPage() {
  const session = await getSession();
  if (!session || session.role !== 'ADMIN') redirect('/admin/login');
  const components = await check();
  const checkedAt = new Date();
  const worst: State = components.some(c => c.state === 'down') ? 'down'
    : components.some(c => c.state === 'degraded') ? 'degraded' : 'operational';
  const headline = worst === 'operational' ? 'All systems operational'
    : worst === 'degraded' ? 'Some systems are degraded' : 'Some systems are down';

  return (
    <section className="container mx-auto px-6 py-10 md:px-10 md:py-16 max-w-[680px] text-slate-900">
      <h1 className="text-4xl font-bold tracking-tight mb-4">Service status</h1>
      <p className={`text-lg font-semibold mb-2 ${STATE_META[worst].text}`} role="status">{headline}</p>
      <p className="text-sm text-slate-700 mb-10">
        Checked{' '}
        <time dateTime={checkedAt.toISOString()}>
          {checkedAt.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })} IST
        </time>
        . Reload the page to check again.
      </p>

      <ul className="divide-y divide-slate-200 border-y border-slate-200">
        {components.map(c => (
          <li key={c.name} className="flex items-start justify-between gap-4 py-4">
            <div className="min-w-0">
              <p className="font-semibold">{c.name}</p>
              <p className="text-sm text-slate-700">{c.detail}</p>
            </div>
            <span className={`inline-flex shrink-0 items-center gap-2 text-sm font-medium ${STATE_META[c.state].text}`}>
              <span aria-hidden="true" className={`h-2 w-2 rounded-full ${STATE_META[c.state].dot}`} />
              {STATE_META[c.state].label}
            </span>
          </li>
        ))}
      </ul>

      <p className="text-sm text-slate-700 mt-10">
        Waiting and failed items are listed in{' '}
        <Link href="/admin/system" className="text-[#2D64F5] underline underline-offset-2">System &amp; Outbox</Link>.
      </p>
    </section>
  );
}
