"use server"

import prisma from "@/lib/prisma"
import { revalidatePath } from "next/cache"
import { getSession } from "./auth-actions"
import { hasPermission } from "@/lib/permissions"
import {
  BookingAuthorityError,
  changeBookingLocker,
  changeBookingSeat,
  pauseConfirmedBooking,
  resumePausedBooking,
} from "@/lib/booking-authority"
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache"
import { loadBookingFacts } from "@/lib/booking-engine/server/server-fact-loader"
import { evaluateBookingSelection } from "@/lib/booking-engine/evaluate-selection"
import type { BookingDraft, BookingResult } from "@/lib/booking-engine/types"
import { createManualConfirmedBooking } from "@/lib/booking-authority"
import { logActivity } from "@/lib/activity-logger"
import * as Sentry from "@sentry/nextjs"
import { isNextControlFlowError } from "@/lib/sentry-utils"

async function authorizeBookingMutation(
  bookingId: string,
  options: { staffOnly?: boolean } = {},
) {
  const session = await getSession()
  if (!session) throw new Error("Unauthorized")
  if (
    options.staffOnly
    && session.role !== "LIBRARIAN"
    && session.role !== "RECEPTIONIST"
    && session.role !== "ADMIN"
  ) {
    throw new Error("Unauthorized")
  }

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      library: { select: { librarianId: true, id: true } },
      student: { select: { id: true, name: true } },
      seat: { select: { id: true, name: true } },
    },
  })
  if (!booking) throw new Error("Booking not found")

  const ownsBooking = !options.staffOnly && booking.studentId === session.userId
  // Owner, admin, or active staff with booking-edit rights for this library.
  const isStaffAllowed = await hasPermission(session, booking.library.id, "bookings.edit")
  if (!ownsBooking && !isStaffAllowed) {
    throw new Error("Unauthorized to modify this booking")
  }
  return { ...booking, session }
}

export async function pauseBooking(bookingId: string) {
  const booking = await authorizeBookingMutation(bookingId)
  await pauseConfirmedBooking(bookingId)
  await invalidateLibraryRuntimeCache(booking.libraryId)

  // Human-readable activity narrative
  await logActivity({
    libraryId: booking.libraryId,
    actorId: booking.session.userId,
    actorName: booking.session.phone || "Staff Member",
    actorRole: booking.session.role,
    studentId: booking.studentId,
    studentName: booking.student?.name || "Student",
    actionType: "MEMBERSHIP_PAUSED",
    description: `Paused ${booking.student?.name || "student"}'s membership`,
  })

  revalidatePath("/")
  revalidatePath("/dashboard/students")
  revalidatePath("/student/dashboard")
  return { success: true }
}

export async function resumeBooking(bookingId: string) {
  const booking = await authorizeBookingMutation(bookingId)
  try {
    const result = await resumePausedBooking(bookingId)
    await invalidateLibraryRuntimeCache(booking.libraryId)

    // Human-readable activity narrative
    await logActivity({
      libraryId: booking.libraryId,
      actorId: booking.session.userId,
      actorName: booking.session.phone || "Staff Member",
      actorRole: booking.session.role,
      studentId: booking.studentId,
      studentName: booking.student?.name || "Student",
      actionType: "MEMBERSHIP_RESUMED",
      description: `Resumed ${booking.student?.name || "student"}'s membership`,
    })

    revalidatePath("/")
    revalidatePath("/dashboard/students")
    revalidatePath("/student/dashboard")
    return { success: true, extendedDays: result.extendedDays }
  } catch (error) {
    if (
      error instanceof BookingAuthorityError
      && error.code === "RESOURCE_TAKEN"
    ) {
      throw new Error("The seat or locker is no longer available for the extension.")
    }
    throw error
  }
}

export async function updateBookingSeat(
  bookingId: string,
  seatId: string | null,
) {
  try {
    const booking = await authorizeBookingMutation(bookingId, { staffOnly: true })
    const oldSeatLabel = booking.seat?.name ? `#${booking.seat.name}` : "Unallocated"
    try {
      await changeBookingSeat(bookingId, seatId)
    } catch (error) {
      if (
        error instanceof BookingAuthorityError
        && error.code === "RESOURCE_TAKEN"
      ) {
        return { error: "That seat is already booked or held for this period." }
      }
      if (error instanceof BookingAuthorityError) {
        return { error: error.message }
      }
      if (error instanceof Error) {
        return { error: error.message }
      }
      return { error: "Failed to update seat" }
    }

    const newSeat = seatId ? await prisma.seat.findUnique({ where: { id: seatId }, select: { name: true } }) : null
    const newSeatLabel = newSeat?.name ? `#${newSeat.name}` : "None"

    await logActivity({
      libraryId: booking.libraryId,
      actorId: booking.session.userId,
      actorName: booking.session.phone || "Staff Member",
      actorRole: booking.session.role,
      studentId: booking.studentId,
      studentName: booking.student?.name || "Student",
      actionType: "SEAT_CHANGED",
      description: `Changed ${booking.student?.name || "student"}'s seat to Seat ${newSeatLabel} from Seat ${oldSeatLabel}`,
      metadata: { oldSeat: oldSeatLabel, newSeat: newSeatLabel },
    })

    await invalidateLibraryRuntimeCache(booking.libraryId)
    revalidatePath("/dashboard/students")
    return { success: true }
  } catch (error) {
    if (error instanceof Error) {
      return { error: error.message }
    }
    return { error: "Failed to update seat" }
  }
}

/**
 * Dashboard "Change Locker": move to another locker, take it away (null), or give one to a
 * student who has none, which adds the price for the days left to their dues.
 */
export async function updateBookingLocker(
  bookingId: string,
  target: { standaloneLockerId: string } | "SEAT" | null,
) {
  try {
    const booking = await authorizeBookingMutation(bookingId, { staffOnly: true })
    const hadLocker = booking.hasLocker || Boolean(booking.standaloneLockerId)
    if (!hadLocker) {
      if (!target) return { success: true as const }
      const { addLockerToBooking } = await import("@/lib/add-locker")
      const added = await addLockerToBooking(booking.session, {
        bookingId,
        standaloneLockerId: target === "SEAT" ? null : target.standaloneLockerId,
        attachedLocker: target === "SEAT",
        paymentMode: "RECEPTION",
      })
      if (!added.success) return { error: added.error }
      return { success: true as const, addedToDues: added.proratedAmount }
    }

    const updated = await changeBookingLocker(bookingId, target)
    const lockers = await prisma.standaloneLocker.findMany({
      where: { id: { in: [booking.standaloneLockerId, updated.standaloneLockerId].filter((id): id is string => Boolean(id)) } },
      select: { id: true, name: true },
    })
    const label = (b: { standaloneLockerId: string | null; hasLocker: boolean }) =>
      lockers.find((l) => l.id === b.standaloneLockerId)?.name ?? (b.hasLocker ? "seat locker" : "no locker")
    const studentName = booking.student?.name || "student"
    await logActivity({
      libraryId: booking.libraryId,
      actorId: booking.session.userId,
      actorName: booking.session.phone || "Staff Member",
      actorRole: booking.session.role,
      studentId: booking.studentId,
      studentName,
      actionType: "LOCKER_CHANGED",
      description: `Changed ${studentName}'s locker from ${label(booking)} to ${label(updated)}`,
      metadata: { oldLocker: label(booking), newLocker: label(updated) },
    })
    await invalidateLibraryRuntimeCache(booking.libraryId)
    revalidatePath("/dashboard/students")
    revalidatePath("/student/dashboard")
    return { success: true as const }
  } catch (error) {
    if (error instanceof BookingAuthorityError && error.code === "RESOURCE_TAKEN") {
      return { error: "That locker is already booked or held for this period." }
    }
    return { error: error instanceof Error ? error.message : "Failed to update locker" }
  }
}

export async function previewBookingDraft(draft: Partial<BookingDraft>): Promise<BookingResult> {
  const session = await getSession()
  if (!session) {
    return {
      status: 'BLOCKED',
      errorCode: 'UNAUTHORIZED',
      userFacingExplanation: 'You must be logged in to preview a booking.'
    }
  }

  try {
    const actor = {
      role: session.role as "STUDENT" | "LIBRARIAN" | "RECEPTIONIST" | "ADMIN",
      isLibraryOwner: false // simplified for now, as exact ownership is checked at execution time
    }

    const facts = await loadBookingFacts(draft, actor, prisma)
    return evaluateBookingSelection(draft, facts)
  } catch (error) {
    if (isNextControlFlowError(error)) throw error;
    Sentry.captureException(error, { tags: { feature: "booking-preview" } });
    console.error("Preview evaluation failed:", error)
    return {
      status: 'BLOCKED',
      errorCode: 'INTERNAL_ERROR',
      userFacingExplanation: 'An error occurred while evaluating the booking.'
    }
  }
}

export async function getBookingFacts(draft: Partial<BookingDraft>) {
  const session = await getSession()
  if (!session?.userId) {
    throw new Error('You must be logged in to load facts.')
  }

  const actor = {
    role: session.role as "STUDENT" | "LIBRARIAN" | "RECEPTIONIST" | "ADMIN",
    isLibraryOwner: false // simplified for now
  }

  return await loadBookingFacts(draft, actor, prisma)
}

export async function executeBookingWorkflowAction(draft: BookingDraft, _idempotencyKey?: string) {
  const session = await getSession()
  if (!session?.userId) {
    return { error: 'You must be logged in to execute bookings.' }
  }

  if (!draft.studentId || !draft.libraryId) {
    return { error: 'Missing required context (studentId or libraryId) for workflow execution.' }
  }

  // This creates a CONFIRMED booking without an online payment (the desk
  // records cash/UPI). Only staff of this library with booking rights may do it.
  if (!(await hasPermission(session, draft.libraryId, 'bookings.create'))) {
    return { error: 'You do not have permission to create bookings for this library.' }
  }

  // Exact student resolution mapping via manual confirmed booking
  const input = {
    operation: draft.operation,
    sourceBookingId: draft.sourceBookingId,
    studentId: draft.studentId,
    libraryId: draft.libraryId,
    planId: draft.planId!,
    seatId: draft.seatId,
    hasLocker: draft.attachedLockerSelected ?? undefined,
    standaloneLockerId: draft.standaloneLockerId,
    requestedStart: draft.requestedStart ?? undefined,
    paymentMethod: draft.paymentMethod,
    source: draft.operation === 'RENEW' ? 'RENEWAL' as const : 'RECEPTION' as const,
    paymentRef: `WORKFLOW_${draft.paymentMethod}_${Date.now()}`
  };

  try {
    const booking = await createManualConfirmedBooking(input);
    return { success: true, bookingId: booking.id };
  } catch (error) {
    if (isNextControlFlowError(error)) throw error;
    if (!(error instanceof BookingAuthorityError)) {
      Sentry.captureException(error, { tags: { feature: "booking-workflow" } });
    }
    console.error("Workflow Execution Failed:", error);
    return { 
      error: error instanceof Error ? error.message : "Workflow failed to execute"
    };
  }
}

export async function addLockerToExistingBookingAction(input: {
  bookingId: string;
  standaloneLockerId?: string | null;
  attachedLocker?: boolean;
  paymentMode: "RECEPTION" | "ONLINE";
}) {
  const session = await getSession();
  if (!session?.userId) {
    return { success: false as const, error: "Please log in to continue." };
  }
  const { addLockerToBooking } = await import("@/lib/add-locker");
  return addLockerToBooking(session, input);
}
