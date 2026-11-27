import { PUBLIC_LIBRARY_SELECT, publicLibrary } from '@/lib/public-library';
export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { mobileLibraryDetailCacheKey } from '@/lib/library-cache';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';

const DETAIL_TTL_SECONDS = 300;

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    
    const timer = createRequestTimer(req);
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return timer.apply(auth.response);
    timer.mark('auth');

    const cacheKey = mobileLibraryDetailCacheKey(id);
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        timer.mark('cache');
        return timer.apply(NextResponse.json({ ...publicLibrary(cached), verified: true }, { headers: { 'X-Cache': 'HIT' } }));
      }
    } catch { /* cache miss on error */ }

    // Allow-list: only what the student app displays. Never return the whole
    // record: it holds owner-only data (KYC documents, admin notes, payment
    // account, Wi-Fi password). Add a field here when the app needs it.
    const library = await prisma.library.findUnique({
      where: { id, kycStatus: 'APPROVED' },
      select: PUBLIC_LIBRARY_SELECT,
    });

    if (!library) {
      return NextResponse.json({ error: 'Library not found' }, { status: 404 });
    }

    // `verified` drives the app's verified badge: the library has passed KYC review.
    const body = { ...publicLibrary(library), verified: true };
    timer.mark('db');
    try { await redis.set(cacheKey, body, { ex: DETAIL_TTL_SECONDS }); } catch { /* ignore */ }
    return timer.apply(NextResponse.json(body, { headers: { 'X-Cache': 'MISS' } }));
  } catch (error) {
    console.error("Error fetching library:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

