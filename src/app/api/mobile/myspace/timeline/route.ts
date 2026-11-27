export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '../../../../../lib/prisma';
import { verifyMobileToken } from '../../../../../lib/mobile-request';

export async function GET(req: Request) {
  try {
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return auth.response;
    const decodedToken = auth.user;

    const user = await prisma.user.findUnique({
      where: { authId: decodedToken.uid }
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const url = new URL(req.url);
    const dateParam = url.searchParams.get('date');
    if (!dateParam) {
      return NextResponse.json({ error: 'Date parameter is required' }, { status: 400 });
    }

    // Parse date (e.g. 2024-08-29)
    // The date is a calendar day in India: 00:00-23:59:59.999 IST, regardless of server time zone.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return NextResponse.json({ error: 'Date must be YYYY-MM-DD' }, { status: 400 });
    }
    const targetDate = new Date(`${dateParam}T00:00:00+05:30`);
    const endDate = new Date(targetDate.getTime() + 86_400_000 - 1);

    const logs = await prisma.checkinLog.findMany({
      where: {
        studentId: user.id,
        timestamp: {
          gte: targetDate,
          lte: endDate,
        },
      },
      orderBy: {
        timestamp: 'asc',
      },
      include: {
        library: {
          select: { name: true }
        }
      }
    });

    // Format logs for timeline
    const timeline = logs.map(log => ({
      id: log.id,
      status: log.status, // "CHECK_IN" or "CHECK_OUT"
      timestamp: log.timestamp.toISOString(),
      libraryName: log.library?.name || 'Library',
    }));

    return NextResponse.json({ timeline });
  } catch (error) {
    console.error('MySpace Timeline API Error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

