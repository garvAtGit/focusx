import prisma from "@/lib/prisma";
import { StudentsClient } from "./StudentsClient";
import { getSession } from "@/app/actions/auth-actions";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { formatStandardDate, startOfDayIST, getTodayISTDateString } from "@/lib/date-utils";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { getCachedStudentPage, getCachedStudentMetadata } from "@/lib/student-cache";
import { UNPAID_REQUEST_REASONS } from "@/lib/membership-status";

export default async function StudentsPage(props: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const searchParams = await props.searchParams;
  const requestedPage = parseInt(searchParams.page as string || "1", 10);
  const page = Number.isFinite(requestedPage) ? Math.max(1, requestedPage) : 1;
  const query = (searchParams.query as string || "").trim();
  const tab = (searchParams.tab as string || "ACTIVE").toUpperCase();
  const PAGE_SIZE = 20;

  const session = await getSession();
  if (!session) redirect("/login");

  const library = await getActiveLibrary(session);
  if (!library) redirect("/onboarding");

  const { hasPermission } = await import("@/lib/permissions");
  const canView = await hasPermission(session, library.id, 'students.view');
  if (!canView) redirect("/dashboard");

  const now = startOfDayIST(new Date());
  const dateStr = getTodayISTDateString();
  const serverNow = now.getTime();
  
  const sevenDaysFromNow = new Date(now);
  sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + 7);

  const normalizedTab = ["ACTIVE", "PAUSED", "EXPIRING", "INACTIVE", "EXPIRED", "REVOKED", "DUES"].includes(tab)
    ? tab
    : "ACTIVE";
  // A student's tab follows their memberships, never their unpaid requests: a
  // request that expired, was rejected or was cancelled leaves the student
  // exactly where they were (Inactive stays Inactive). Only a staff revoke
  // puts someone in Revoked. Lists and counts below share these fragments.
  const unpaidReasons = Prisma.join([...UNPAID_REQUEST_REASONS]);
  const isMembership = (alias: string) => Prisma.sql`(
    ${Prisma.raw(alias)}."status" IN ('CONFIRMED', 'COMPLETED')
    OR (${Prisma.raw(alias)}."status" = 'CANCELLED' AND ${Prisma.raw(alias)}."revokedReason" IS NOT NULL AND ${Prisma.raw(alias)}."revokedReason" NOT IN (${unpaidReasons}))
  )`;
  const hasCurrentPlan = Prisma.sql`EXISTS (
    SELECT 1 FROM "Booking" b2
    WHERE b2."studentId" = b."studentId" AND b2."libraryId" = ${library.id} AND b2."status" = 'CONFIRMED'
      AND (b2."endTime" >= ${now} OR b2."isPaused" = true)
  )`;
  const latestMembershipIsRevoked = Prisma.sql`COALESCE((
    SELECT b3."status" = 'CANCELLED' FROM "Booking" b3
    WHERE b3."studentId" = b."studentId" AND b3."libraryId" = ${library.id} AND ${isMembership("b3")}
    ORDER BY b3."createdAt" DESC LIMIT 1
  ), false)`;
  const endedMembership = Prisma.sql`b."status" IN ('CONFIRMED', 'COMPLETED') AND b."endTime" < ${now} AND NOT ${hasCurrentPlan} AND NOT ${latestMembershipIsRevoked}`;
  // Ended plans stay in the "Expired" tab (value INACTIVE) until staff add a note and press
  // "Mark as Inactive", which moves them to the "Inactive" tab (value EXPIRED). Never by itself.
  const markedInactive = Prisma.sql`u."isExpiredLead" IS TRUE`;
  // Ended plans: whoever ended most recently comes first. Other tabs: newest booking first.
  const orderColumn = normalizedTab === "INACTIVE" || normalizedTab === "EXPIRED" ? Prisma.sql`"endTime"` : Prisma.sql`"createdAt"`;
  const tabPredicate =
    normalizedTab === "PAUSED"
      ? Prisma.sql`b."status" = 'CONFIRMED' AND b."isPaused" = true`
      : normalizedTab === "DUES"
        ? Prisma.sql`b."status" = 'CONFIRMED' AND b."amountDuePaise" > 0`
        : normalizedTab === "EXPIRING"
          ? Prisma.sql`b."status" = 'CONFIRMED' AND b."endTime" >= ${now} AND b."endTime" <= ${sevenDaysFromNow} AND b."isPaused" = false`
          : normalizedTab === "INACTIVE"
            ? Prisma.sql`${endedMembership} AND NOT (${markedInactive})`
            : normalizedTab === "EXPIRED"
              ? Prisma.sql`${endedMembership} AND ${markedInactive}`
              : normalizedTab === "REVOKED"
                ? Prisma.sql`b."status" = 'CANCELLED' AND ${isMembership("b")} AND NOT ${hasCurrentPlan} AND ${latestMembershipIsRevoked}`
            : Prisma.sql`b."status" = 'CONFIRMED' AND b."endTime" >= ${now} AND b."isPaused" = false`;
  const searchPredicate = query
    ? Prisma.sql`AND (
        u."name" ILIKE ${`%${query}%`}
        OR u."phone" ILIKE ${`%${query}%`}
        OR u."uniqueId" ILIKE ${`%${query}%`}
      )`
    : Prisma.empty;

  const fetchView = async () => {
    const [pagedIds, countRows] = await Promise.all([
      prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT candidate."id"
        FROM (
          SELECT DISTINCT ON (b."studentId")
            b."id",
            b."createdAt",
            b."endTime",
            b."studentId"
          FROM "Booking" b
          INNER JOIN "User" u ON u."id" = b."studentId"
          WHERE b."libraryId" = ${library.id}
            AND ${tabPredicate}
            ${searchPredicate}
          ORDER BY b."studentId", b.${orderColumn} DESC
        ) candidate
        ORDER BY candidate.${orderColumn} DESC, candidate."id"
        LIMIT ${PAGE_SIZE}
        OFFSET ${(page - 1) * PAGE_SIZE}
      `),
      prisma.$queryRaw<Array<{
        active: number;
        paused: number;
        dues: number;
        expiring: number;
        inactive: number;
        expired: number;
        revoked: number;
      }>>(Prisma.sql`
        WITH StudentStates AS (
          SELECT 
            b."studentId",
            BOOL_OR(b."status" = 'CONFIRMED' AND b."endTime" >= ${now} AND b."isPaused" = false) AS has_active,
            BOOL_OR(b."status" = 'CONFIRMED' AND b."isPaused" = true) AS has_paused,
            BOOL_OR(b."status" = 'CONFIRMED' AND b."amountDuePaise" > 0) AS has_dues,
            BOOL_OR(b."status" = 'CONFIRMED' AND b."endTime" >= ${now} AND b."endTime" <= ${sevenDaysFromNow} AND b."isPaused" = false) AS has_expiring,
            BOOL_OR(b."status" IN ('CONFIRMED', 'COMPLETED') AND b."endTime" < ${now}) AS has_ended_membership,
            BOOL_OR(b."status" = 'CANCELLED' AND ${isMembership("b")}) AS has_revocation,
            BOOL_AND(${latestMembershipIsRevoked}) AS latest_is_revoked,
            BOOL_OR(${markedInactive}) AS is_marked_inactive
          FROM "Booking" b
          INNER JOIN "User" u ON u."id" = b."studentId"
          WHERE b."libraryId" = ${library.id}
          ${searchPredicate}
          GROUP BY b."studentId"
        )
        SELECT 
          COUNT(*) FILTER (WHERE has_active)::int AS "active",
          COUNT(*) FILTER (WHERE has_paused)::int AS "paused",
          COUNT(*) FILTER (WHERE has_dues)::int AS "dues",
          COUNT(*) FILTER (WHERE has_expiring)::int AS "expiring",
          COUNT(*) FILTER (WHERE NOT has_active AND NOT has_paused AND has_ended_membership AND NOT latest_is_revoked AND NOT is_marked_inactive)::int AS "inactive",
          COUNT(*) FILTER (WHERE NOT has_active AND NOT has_paused AND has_ended_membership AND NOT latest_is_revoked AND is_marked_inactive)::int AS "expired",
          COUNT(*) FILTER (WHERE NOT has_active AND NOT has_paused AND has_revocation AND latest_is_revoked)::int AS "revoked"
        FROM StudentStates
      `),
    ]);

    const bookingIds = pagedIds.map(({ id }) => id);
    const unorderedBookings = await prisma.booking.findMany({
      where: { id: { in: bookingIds } },
      include: {
        student: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            uniqueId: true,
            profilePhotoUrl: true,
            rfidTag: true,
            crmNote: true,
            isExpiredLead: true,
            digilockerVerified: true,
            kycAadhaarStatus: true,
          },
        },
        plan: true,
        seat: true,
        standaloneLocker: true,
      },
    });
    const bookingOrder = new Map(bookingIds.map((id, index) => [id, index]));
    const bookings = unorderedBookings.sort(
      (a, b) => (bookingOrder.get(a.id) ?? 0) - (bookingOrder.get(b.id) ?? 0),
    );

    const counts = countRows[0] ?? {
      active: 0,
      paused: 0,
      dues: 0,
      expiring: 0,
      inactive: 0,
      expired: 0,
      revoked: 0,
    };

    return { bookings, counts };
  };

  const { bookings, counts } = query
    ? await fetchView()
    : await getCachedStudentPage(library.id, normalizedTab, page, dateStr, fetchView);
  const totalStudentsCount =
    normalizedTab === "PAUSED"
      ? counts.paused
      : normalizedTab === "DUES"
        ? counts.dues
        : normalizedTab === "EXPIRING"
          ? counts.expiring
          : normalizedTab === "INACTIVE"
            ? counts.inactive
            : normalizedTab === "EXPIRED"
              ? counts.expired
              : normalizedTab === "REVOKED"
                ? counts.revoked
                : counts.active;

  const { plans, seats, standaloneLockers } = await getCachedStudentMetadata(library.id, async () => {
    const [plans, seats, standaloneLockers] = await Promise.all([
      prisma.plan.findMany({
        where: { libraryId: library.id, isActive: true }
      }),
      prisma.seat.findMany({
        where: { libraryId: library.id },
        orderBy: { name: 'asc' }
      }),
      prisma.standaloneLocker.findMany({
        where: { libraryId: library.id }
      }),
    ]);
    return { plans, seats, standaloneLockers };
  });

  const [activeBookings, activeLeases] = await Promise.all([
    prisma.booking.findMany({
      where: {
        libraryId: library.id,
        status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] },
        endTime: { gt: new Date() }
      },
      select: { standaloneLockerId: true, seatId: true },
    }),
    prisma.resourceLease.findMany({
      where: {
        libraryId: library.id,
        resourceType: 'STANDALONE_LOCKER',
        expiresAt: { gt: new Date() },
      },
      select: { resourceId: true },
    }),
  ]);

  const occupiedStandaloneLockerIds = Array.from(new Set([
    ...activeBookings.map(b => b.standaloneLockerId).filter(Boolean),
    ...activeLeases.map(l => l.resourceId),
  ])) as string[];

  const occupiedSeatIds = Array.from(new Set(
    activeBookings.map(b => b.seatId).filter(Boolean)
  )) as string[];

  return (
    <div className="w-full mx-auto space-y-6">
      <StudentsClient 
        bookings={bookings as any} 
        plans={plans} 
        seats={seats} 
        standaloneLockers={standaloneLockers}
        occupiedStandaloneLockerIds={occupiedStandaloneLockerIds}
        occupiedSeatIds={occupiedSeatIds}
        totalCount={totalStudentsCount} 
        tabCounts={counts}
        currentPage={page} 
        searchQuery={query} 
        serverNow={serverNow}
        serverDateStr={dateStr}
        libraryId={library.id}
      />
    </div>
  );
}
