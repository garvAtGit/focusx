import prisma from '@/lib/prisma';
import { legacyTimestampFromUtc } from '@/lib/legacy-timestamp';

export async function GET() {
  try {
    const total = await prisma.relay.count();
    // Matches the existing fleet health monitor's two-minute heartbeat window.
    const stale = await prisma.relay.count({ where: { OR: [
      { lastSeenAt: null }, { lastSeenAt: { lt: legacyTimestampFromUtc(new Date(Date.now() - 120000)) } },
    ] } });
    const status = total === 0 ? 'UNKNOWN' : stale > 0 ? 'DEGRADED' : 'UP';
    return Response.json({ status }, { status: status === 'UP' ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json({ status: 'UNKNOWN' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
