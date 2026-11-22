export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { redis } from '@/lib/redis';
import { MOBILE_CATALOGUE_CACHE_KEY } from '@/lib/library-cache';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';

const CATALOGUE_TTL_SECONDS = 300;

export async function GET(req: Request) {
  try {
    const timer = createRequestTimer(req);
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return timer.apply(auth.response);
    timer.mark('auth');

    try {
      const cached = await redis.get(MOBILE_CATALOGUE_CACHE_KEY);
      if (cached) {
        timer.mark('cache');
        return timer.apply(NextResponse.json({ libraries: cached }, { headers: { 'X-Cache': 'HIT' } }));
      }
    } catch { /* cache miss on error */ }

    const libraries = await prisma.library.findMany({
      where: { kycStatus: 'APPROVED' },
      // Only the fields the app list uses (never the whole record).
      select: {
        id: true,
        name: true,
        address: true,
        locality: true,
        city: true,
        photos: true,
        facilities: true,
        metroStation: true,
        metroDistance: true,
        openingTime: true,
        closingTime: true,
        kycStatus: true,
        plans: {
          where: { isActive: true },
          select: {
            id: true,
            validityDays: true,
            price: true,
            discount: true,
            type: true,
            name: true,
          }
        }
      }
    });
    timer.mark('db');

    // Format for mobile app
    const formattedLibraries = libraries.map(lib => ({
      id: lib.id,
      name: lib.name,
      address: lib.address,
      locality: lib.locality || lib.city,
      photos: lib.photos || [],
      lat: null,
      lng: null,
      plans: lib.plans,
      facilities: lib.facilities || [],
      metroStation: lib.metroStation,
      metroDistance: lib.metroDistance,
      openingTime: lib.openingTime,
      closingTime: lib.closingTime,
      // Every listed library has passed KYC review; the app shows this as its verified badge.
      verified: lib.kycStatus === 'APPROVED',
    }));

    try { await redis.set(MOBILE_CATALOGUE_CACHE_KEY, formattedLibraries, { ex: CATALOGUE_TTL_SECONDS }); } catch { /* ignore */ }
    return timer.apply(NextResponse.json({ libraries: formattedLibraries }, { headers: { 'X-Cache': 'MISS' } }));
  } catch (error) {
    console.error("Mobile libraries fetch error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

