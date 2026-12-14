import { timingSafeEqual } from 'node:crypto';
import { after } from 'next/server';
import prisma from '@/lib/prisma';

/**
 * LibraryNear (librarynear.com) shows the plans of libraries listed here and sends
 * students to /library/<id>?plan=<planId>&from=librarynear to book them.
 * FocusX owns the plans: LibraryNear reads /api/public/libraries and never writes here.
 */
const LIBRARYNEAR_URL = process.env.LIBRARY_NEAR_URL || 'https://www.librarynear.com';

/** True only with the shared secret. No secret configured means nobody gets in. */
export function hasLibraryNearSecret(req: Request): boolean {
  const secret = process.env.LIBRARY_NEAR_SYNC_SECRET?.trim();
  if (!secret) return false;
  const given = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
  const a = Buffer.from(secret);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** What the student pays for the plan alone, rounded the way checkout rounds it (pricing-policy.ts). */
export function planFinalPaise(plan: { pricePaise: number; discount: number | null }): number {
  return plan.discount ? plan.pricePaise - Math.round((plan.pricePaise * plan.discount) / 100) : plan.pricePaise;
}

export async function publicListings({ id, withPhones }: { id?: string; withPhones: boolean }) {
  const libraries = await prisma.library.findMany({
    where: { kycStatus: 'APPROVED', ...(id ? { id } : {}) },
    select: {
      id: true, name: true, address: true, locality: true, city: true,
      managerPhone: true, whatsapp: true,
      plans: {
        where: { isActive: true },
        select: { id: true, name: true, type: true, durationHours: true, validityDays: true, pricePaise: true, discount: true },
      },
    },
    orderBy: { name: 'asc' },
  });
  return libraries.map(({ managerPhone, whatsapp, plans, ...library }) => ({
    ...library,
    name: library.name.trim(),
    // Public on each library page, but not handed out as one bulk list. LibraryNear uses them to suggest the match.
    ...(withPhones && { phones: [...new Set([managerPhone, whatsapp].filter((phone): phone is string => Boolean(phone)))] }),
    plans: plans
      .map(plan => ({
        id: plan.id,
        name: plan.name,
        reservedSeat: plan.type === 'FIXED',
        hoursPerDay: plan.durationHours,
        validityDays: plan.validityDays,
        price: plan.pricePaise / 100,
        discountPercent: plan.discount ?? 0,
        finalPrice: planFinalPaise(plan) / 100,
      }))
      .sort((a, b) => a.validityDays - b.validityDays || a.finalPrice - b.finalPrice),
  }));
}

/**
 * Tell LibraryNear a library's plans or approval changed, after the response is sent.
 * It then reads the plans back from us. Never fails the caller: LibraryNear also
 * refreshes every night.
 */
export function notifyLibraryNear(libraryId: string): void {
  const secret = process.env.LIBRARY_NEAR_SYNC_SECRET?.trim();
  if (!secret) return;
  try {
    after(async () => {
      try {
        const res = await fetch(`${LIBRARYNEAR_URL}/api/focusx/sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
          body: JSON.stringify({ libraryId }),
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) console.warn('[LibraryNear] plan update refused:', res.status);
      } catch (error) {
        console.warn('[LibraryNear] plan update not delivered:', error instanceof Error ? error.message : error);
      }
    });
  } catch {
    // after() only works inside a request (not in scripts or tests).
  }
}

const REFERRERS = new Set(['librarynear']);

/**
 * Remember which site sent this booking. Runs after the response and is allowed to
 * fail: a booking or payment must never depend on it.
 */
export function recordReferral(from: unknown, booking: { intentId?: string; bookingId?: string }): void {
  if (typeof from !== 'string' || !REFERRERS.has(from)) return;
  try {
    after(async () => {
      try {
        const intentId = booking.intentId
          ?? (await prisma.bookingIntent.findUnique({ where: { bookingId: booking.bookingId }, select: { id: true } }))?.id;
        if (!intentId) return;
        await prisma.bookingReferral.upsert({
          where: { bookingIntentId: intentId },
          create: { bookingIntentId: intentId, source: from },
          update: {},
        });
      } catch (error) {
        console.warn('[referral] not recorded:', error instanceof Error ? error.message : error);
      }
    });
  } catch {
    // Outside a request: nothing to record.
  }
}
