import prisma from "@/lib/prisma";
import * as Sentry from "@sentry/nextjs";
import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache";
import { logActivity } from "@/lib/activity-logger";
import { lockerChargePaise } from "@/lib/locker-pricing";
import { hasPermission } from "@/lib/permissions";
import type { SessionData } from "@/app/actions/auth-actions";

/**
 * Adding a locker to a plan that is already running, shared by the website
 * (addLockerToExistingBookingAction) and the app (/api/mobile/bookings/[id]/locker).
 * Pay at reception: the locker is theirs at once and the charge goes on their dues.
 * Pay online: the webhook (attachPaidLocker) gives the locker once the payment is in.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days the locker will be used: from today, or from the plan's start if it hasn't begun. */
function lockerDays(booking: { startTime: Date; endTime: Date }, now: Date): number {
  const from = Math.max(now.getTime(), booking.startTime.getTime());
  return Math.max(1, Math.ceil((booking.endTime.getTime() - from) / DAY_MS));
}

type Db = Prisma.TransactionClient | typeof prisma;

/** Lockers someone has now, or is holding while they pay. */
async function takenLockerIds(db: Db, libraryId: string, now: Date, onlyId?: string): Promise<Set<string>> {
  const [bookings, leases] = await Promise.all([
    db.booking.findMany({
      where: { libraryId, standaloneLockerId: onlyId ?? { not: null }, status: "CONFIRMED", endTime: { gt: now } },
      select: { standaloneLockerId: true },
    }),
    db.resourceLease.findMany({
      where: { libraryId, resourceType: "STANDALONE_LOCKER", expiresAt: { gt: now }, ...(onlyId ? { resourceId: onlyId } : {}) },
      select: { resourceId: true },
    }),
  ]);
  return new Set([...bookings.map((b) => b.standaloneLockerId!), ...leases.map((l) => l.resourceId)]);
}

/** Free lockers at a library, in natural order (Locker 2 before Locker 10). `price` is rupees per 30 days. */
export async function freeLockers(libraryId: string, now = new Date()) {
  const [lockers, taken] = await Promise.all([
    prisma.standaloneLocker.findMany({ where: { libraryId }, select: { id: true, name: true, price: true } }),
    takenLockerIds(prisma, libraryId, now),
  ]);
  return lockers
    .filter((l) => !taken.has(l.id))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** What a student can add to this booking, with the price for the days left. Null when it isn't theirs. */
export async function lockerOptions(bookingId: string, studentId: string) {
  const booking = await prisma.booking.findFirst({
    where: { id: bookingId, studentId },
    include: { seat: true, plan: { select: { type: true } }, standaloneLocker: { select: { name: true } }, library: { select: { name: true } } },
  });
  if (!booking) return null;
  const now = new Date();
  const current = booking.standaloneLocker?.name ?? (booking.hasLocker ? "Seat locker" : null);
  const open = booking.status === "CONFIRMED" && booking.endTime > now;
  const days = lockerDays(booking, now);
  const lockers = open && !current ? await freeLockers(booking.libraryId, now) : [];
  return {
    library: booking.library.name,
    endTime: booking.endTime,
    days,
    open,
    current,
    seatLocker: open && !current && booking.seat?.hasLocker && booking.plan.type === "FIXED"
      ? { name: `Locker at seat ${booking.seat.name}`, amountPaise: Math.round((booking.seat.lockerPriceDaily || 0) * days) * 100 }
      : null,
    lockers: lockers.map((l) => ({ id: l.id, name: l.name, amountPaise: lockerChargePaise(l.price, days) })),
  };
}

class LockerError extends Error {}

export async function addLockerToBooking(
  actor: SessionData,
  input: { bookingId: string; standaloneLockerId?: string | null; attachedLocker?: boolean; paymentMode: "RECEPTION" | "ONLINE"; fromApp?: boolean },
) {
  const booking = await prisma.booking.findUnique({
    where: { id: input.bookingId },
    include: {
      library: { select: { id: true, name: true, librarianId: true } },
      student: { select: { name: true, phone: true, email: true } },
      seat: true,
    },
  });
  if (!booking) return { success: false as const, error: "Active booking not found." };
  // Owner, admin, or staff allowed to edit bookings at this library; not staff of another one.
  // The app is only ever a student adding to their own plan.
  const isStaff = !input.fromApp && booking.studentId !== actor.userId && await hasPermission(actor, booking.library.id, "bookings.edit");
  if (booking.studentId !== actor.userId && !isStaff) return { success: false as const, error: "Unauthorized access to this booking." };
  const now = new Date();
  if (booking.status !== "CONFIRMED" || booking.endTime <= now) return { success: false as const, error: "This booking is no longer active." };
  if (booking.hasLocker || booking.standaloneLockerId) return { success: false as const, error: "This booking already has an assigned locker." };

  const remainingDays = lockerDays(booking, now);
  let amountPaise: number;
  let lockerName: string;
  let standaloneLockerId: string | null = null;
  if (input.standaloneLockerId) {
    const locker = await prisma.standaloneLocker.findUnique({ where: { id: input.standaloneLockerId } });
    if (!locker || locker.libraryId !== booking.libraryId) return { success: false as const, error: "Locker not found in this library." };
    if ((await takenLockerIds(prisma, booking.libraryId, now, locker.id)).size > 0) {
      return { success: false as const, error: `Locker ${locker.name} is already booked or occupied.` };
    }
    amountPaise = lockerChargePaise(locker.price, remainingDays);
    lockerName = locker.name;
    standaloneLockerId = locker.id;
  } else if (input.attachedLocker && booking.seat?.hasLocker) {
    amountPaise = Math.round((booking.seat.lockerPriceDaily || 0) * remainingDays) * 100;
    lockerName = `Seat ${booking.seat.name} Locker`;
  } else {
    return { success: false as const, error: "Please select an available locker." };
  }
  const proratedAmount = amountPaise / 100;
  const studentName = booking.student?.name || booking.student?.phone || "A student";

  if (input.paymentMode === "RECEPTION") {
    try {
      // Serializable, so two students can't take the same locker and a double tap can't charge twice.
      await prisma.$transaction(async (tx) => {
        const fresh = await tx.booking.findUnique({
          where: { id: booking.id },
          select: { status: true, hasLocker: true, standaloneLockerId: true, amountDuePaise: true },
        });
        if (!fresh || fresh.status !== "CONFIRMED") throw new LockerError("This booking is no longer active.");
        if (fresh.hasLocker || fresh.standaloneLockerId) throw new LockerError("This booking already has an assigned locker.");
        if (standaloneLockerId && (await takenLockerIds(tx, booking.libraryId, now, standaloneLockerId)).size > 0) {
          throw new LockerError(`Locker ${lockerName} was just taken by another student.`);
        }
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            // hasLocker means the seat's own locker; a standalone one has its id (as attachPaidLocker does).
            ...(standaloneLockerId ? { standaloneLockerId } : { hasLocker: true }),
            amountDuePaise: (fresh.amountDuePaise ?? 0) + amountPaise,
          },
        });
        await logActivity({
          libraryId: booking.libraryId,
          actorId: actor.userId,
          actorName: isStaff ? actor.phone || "Staff Member" : studentName,
          actorRole: actor.role,
          studentId: booking.studentId,
          studentName,
          actionType: "PLAN_CHANGED",
          description: `Added ${lockerName} for ₹${proratedAmount} to membership`,
          metadata: { lockerName, proratedAmount },
        }, tx);
      }, { isolationLevel: "Serializable" });
    } catch (err) {
      if (err instanceof LockerError) return { success: false as const, error: err.message };
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
        return { success: false as const, error: "Someone else was choosing a locker at the same moment. Please try again." };
      }
      console.error("Adding a locker failed:", err);
      return { success: false as const, error: "Could not add the locker. Please try again." };
    }

    // The locker is theirs from here on; a failed message or cache must not say otherwise.
    try {
      const { createNotification } = await import("@/lib/notifications");
      await createNotification({
        recipientId: booking.studentId,
        title: "Locker Added! 🔒",
        message: `Locker "${lockerName}" is assigned for remaining ${remainingDays} days. Please pay ₹${proratedAmount} at the reception.`,
        type: "SYSTEM",
        actionUrl: "/student/dashboard",
      });
      if (booking.library.librarianId) {
        await createNotification({
          recipientId: booking.library.librarianId,
          title: "Student Added Locker (Desk Payment)",
          message: `${studentName} added Locker "${lockerName}". Collect ₹${proratedAmount} at reception.`,
          type: "ATTENDANCE_ALERT",
          actionUrl: "/dashboard/students",
        });
      }
      await invalidateLibraryRuntimeCache(booking.libraryId);
      const { invalidateStudentsCache } = await import("@/lib/student-cache");
      await invalidateStudentsCache(booking.libraryId);
      revalidatePath("/student/dashboard");
      revalidatePath("/dashboard/students");
      revalidatePath(`/library/${booking.libraryId}`);
    } catch (err) {
      console.error("Locker added, but telling people about it failed:", err);
    }
    return { success: true as const, mode: "RECEPTION" as const, proratedAmount, remainingDays, lockerName };
  }

  try {
    const { getRazorpayClient } = await import("@/lib/razorpay");
    const link = await getRazorpayClient().paymentLink.create({
      amount: amountPaise,
      currency: "INR",
      description: `Locker Add-on (${lockerName}) for ${remainingDays} days`,
      customer: {
        name: booking.student?.name || booking.student?.phone || "Student",
        contact: booking.student?.phone || undefined,
        email: booking.student?.email || undefined,
      },
      notify: { sms: true, email: false },
      reminder_enable: true,
      notes: {
        type: "ADD_LOCKER",
        bookingId: booking.id,
        standaloneLockerId: standaloneLockerId || "",
        attachedLocker: standaloneLockerId ? "false" : "true",
        studentId: booking.studentId,
        libraryId: booking.libraryId,
        proratedAmount: String(proratedAmount),
      },
      callback_url: `${process.env.NEXT_PUBLIC_APP_URL || "https://www.focusx.in"}${input.fromApp ? `/qr/locker-paid?b=${booking.id}` : "/student/dashboard"}`,
      callback_method: "get",
    });
    return { success: true as const, mode: "ONLINE" as const, paymentUrl: link.short_url, proratedAmount, remainingDays, lockerName };
  } catch (err) {
    Sentry.withScope((scope) => {
      scope.setTag("feature", "payment-locker-link");
      scope.setTag("bookingId", booking.id);
      Sentry.captureException(new Error(err instanceof Error ? err.message : "Razorpay payment link creation failed"));
    });
    console.error("Online payment link creation failed:", err);
    return { success: false as const, error: "Online payment gateway is temporarily unavailable. Please choose 'Pay at Reception' to secure your locker." };
  }
}
