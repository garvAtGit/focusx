import { Prisma } from '@prisma/client';
import prisma from '@/lib/prisma';

export async function catalogueAvailability(libraryIds: string[]) {
  if (!libraryIds.length) return new Map<string, number>();
  // Same occupied-seat rule as the booking surface: confirmed unexpired seats
  // plus unexpired holds. This is a point-in-time view, not a future guarantee.
  const now = new Date();
  const rows = await prisma.$queryRaw<Array<{ libraryId: string; available: bigint }>>(Prisma.sql`
    SELECT s."libraryId", COUNT(*) FILTER (WHERE
      NOT EXISTS (SELECT 1 FROM "Booking" b WHERE b."seatId" = s.id AND b.status = 'CONFIRMED' AND b."endTime" > ${now})
      AND NOT EXISTS (SELECT 1 FROM "ResourceLease" r WHERE r."resourceType" = 'SEAT' AND r."resourceId" = s.id AND r."expiresAt" > ${now})
    )::bigint AS available
    FROM "Seat" s WHERE s."libraryId" IN (${Prisma.join(libraryIds)}) AND s.type IN ('NORMAL', 'PREMIUM')
    GROUP BY s."libraryId"
  `);
  return new Map(rows.map(row => [row.libraryId, Number(row.available)]));
}
