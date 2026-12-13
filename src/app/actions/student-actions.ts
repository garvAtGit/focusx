'use server'

import prisma from "@/lib/prisma"
import { revalidatePath } from "next/cache"
import { BookingIntentSource, Prisma, Role } from "@prisma/client"
import { getSession } from "./auth-actions"
import {
  BookingAuthorityError,
  confirmPendingReceptionBooking,
  createManualConfirmedBooking,
  extendBookingByPlan,
  manualPaymentReference,
  rescheduleBooking,
  revokeConfirmedBookings,
} from "@/lib/booking-authority"
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache"
import { invalidateStudentsCache } from "@/lib/student-cache"
import { getActiveLibrary } from "@/lib/dashboard-utils"
import { requirePermission, hasPermission } from "@/lib/permissions"
import { generateInitialUniqueUsername } from "@/lib/username-validator"
import { serializeStudentForLibrarian } from "@/lib/student-serializer"
import { getActiveGrantForLibrarian } from "./student-info-request-actions"
import { logActivity } from "@/lib/activity-logger"
import * as Sentry from "@sentry/nextjs"
import { isNextControlFlowError } from "@/lib/sentry-utils"

function isPrismaUniqueError(error: unknown, target?: string): boolean {
  if (
    typeof error !== "object"
    || error === null
    || !("code" in error)
    || error.code !== "P2002"
  ) {
    return false
  }
  if (!target || !("meta" in error) || typeof error.meta !== "object" || !error.meta) {
    return true
  }

  const metaTarget = "target" in error.meta ? error.meta.target : null
  return Array.isArray(metaTarget)
    ? metaTarget.some((value) => String(value).includes(target))
    : String(metaTarget ?? "").includes(target)
}

// Utility to generate a random FD-YYXXXX string
async function generateUniqueId() {
  let isUnique = false;
  let newId = '';
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const yearStr = new Date().getFullYear().toString().slice(2, 4);

  while (!isUnique) {
    let randomPart = '';
    for (let i = 0; i < 4; i++) {
      randomPart += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    newId = "FD-" + yearStr + randomPart;
    const existing = await prisma.user.findUnique({ where: { uniqueId: newId } });
    if (!existing) isUnique = true;
  }
  
  return newId;
}

export async function getStudentByPhoneOrAuthId(authId?: string, phone?: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN')) return { error: "Unauthorized" };

  let student = null;
  if (authId) {
    student = await prisma.user.findUnique({ where: { authId } });
  }

  if (!student && phone) {
    const normalizedPhone = phone.replace(/\s+/g, '');
    student = await prisma.user.findFirst({ 
      where: { 
        OR: [
          { phone },
          { phone: normalizedPhone },
          { phone: { endsWith: normalizedPhone.slice(-10) } }
        ]
      } 
    });
  }

  if (!student) return null;

  // Full details only for admins, KYC-approved libraries, or students already linked to
  // the caller's library. Anyone can now become a librarian by creating a library, so an
  // unapproved librarian only learns that the number exists (to avoid a duplicate account).
  let fullDetails = session.role === 'ADMIN';
  if (!fullDetails) {
    const ownLibraries = await prisma.library.findMany({
      where: { librarianId: session.userId },
      select: { id: true, kycStatus: true },
    });
    fullDetails = ownLibraries.some((l) => l.kycStatus === 'APPROVED');
    if (!fullDetails && ownLibraries.length > 0) {
      const linked = await prisma.booking.findFirst({
        where: { studentId: student.id, libraryId: { in: ownLibraries.map((l) => l.id) } },
        select: { id: true },
      });
      fullDetails = !!linked;
    }
  }
  if (!fullDetails) {
    return {
      name: student.name,
      email: null,
      phone: student.phone,
      dob: "",
      gender: null,
      address: null,
      digilockerVerified: false,
    };
  }

  return {
    name: student.name,
    email: student.email,
    phone: student.phone,
    dob: student.dob ? student.dob.toISOString().split('T')[0] : "",
    gender: student.gender,
    address: student.address,
    digilockerVerified: student.digilockerVerified
  };
}

export async function assignUniqueIdToStudent(studentId: string) {
  const session = await getSession();
  if (!session) return { error: "Unauthorized" };

  const library = await getActiveLibrary(session);
  if (!library) return { error: "Library not found" };

  const authCheck = await requirePermission(session, library.id, 'students.edit');
  if (!authCheck.authorized) return { error: authCheck.error };

  const student = await prisma.user.findUnique({ where: { id: studentId } });
  if (!student) return { error: "Student not found" };
  if (student.uniqueId) return { success: true, uniqueId: student.uniqueId };

  const newId = await generateUniqueId();
  await prisma.user.update({
    where: { id: studentId },
    data: { uniqueId: newId }
  });

  const studentBooking = await prisma.booking.findFirst({
    where: { studentId },
    select: { libraryId: true },
    orderBy: { createdAt: "desc" },
  });
  if (studentBooking?.libraryId) {
    await invalidateStudentsCache(studentBooking.libraryId);
  }

  revalidatePath("/dashboard/students");
  return { success: true, uniqueId: newId };
}

export async function approveReceptionPayment(bookingId: string, paymentMethod: string) {
  const session = await getSession();
  if (!session) return { error: "Unauthorized" };

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { library: { select: { librarianId: true } } },
  });
  if (!booking) return { error: "Invalid booking" };

  const authCheck = await requirePermission(session, booking.libraryId, 'bookings.approve');
  if (!authCheck.authorized) {
    return { error: authCheck.error };
  }
  if (booking.status !== 'PENDING_PAYMENT') return { error: "Booking is not pending payment" };

  try {
    await confirmPendingReceptionBooking(bookingId, paymentMethod);
  } catch (error) {
    if (isNextControlFlowError(error)) throw error;
    if (!(error instanceof BookingAuthorityError)) {
      Sentry.captureException(error, { tags: { feature: "booking-approve" } });
    }
    return {
      error:
        error instanceof Error
          ? error.message
          : "Unable to approve this booking",
    };
  }

  await invalidateLibraryRuntimeCache(booking.libraryId);
  revalidatePath("/dashboard/students");
  return { success: true };
}

export async function revokeBooking(bookingId: string, reason?: string) {
  const session = await getSession();
  if (!session) return { error: "Unauthorized" };

  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      student: { select: { id: true, name: true } },
    },
  });
  if (!booking) return { error: "Invalid booking" };

  const authCheck = await requirePermission(session, booking.libraryId, 'bookings.cancel');
  if (!authCheck.authorized) {
    return { error: authCheck.error };
  }

  const sanitizedReason = reason?.trim() || "ACCESS_REVOKED_BY_STAFF";
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    // 1. Explicitly cancel the target booking with revocation reason and end it
    //    immediately. A plan that already ended keeps its real end date.
    await tx.booking.update({
      where: { id: bookingId },
      data: {
        status: 'CANCELLED',
        endTime: booking.endTime < now ? booking.endTime : now,
        revokedReason: sanitizedReason,
      },
    });

    // 2. Also cancel this student's running and upcoming plans in this library.
    //    Plans that already ended are history and are left untouched.
    await tx.booking.updateMany({
      where: {
        studentId: booking.studentId,
        libraryId: booking.libraryId,
        status: 'CONFIRMED',
        id: { not: bookingId },
        endTime: { gt: now },
      },
      data: {
        status: 'CANCELLED',
        endTime: now,
        revokedReason: sanitizedReason,
      },
    });

    // 3. Atomically record staff activity inside transaction (Transactional Outbox)
    const studentName = booking.student?.name || "Student";
    await logActivity({
      libraryId: booking.libraryId,
      actorId: session.userId,
      actorName: session.phone || "Staff Member",
      actorRole: session.role,
      studentId: booking.studentId,
      studentName,
      actionType: "BOOKING_REVOKED",
      description: `Revoked membership for ${studentName}${reason ? ': ' + reason : ''}`,
      metadata: { reason: sanitizedReason, bookingId },
    }, tx);
  });

  await invalidateLibraryRuntimeCache(booking.libraryId);
  revalidatePath("/dashboard/students");
  revalidatePath("/dashboard/history");
  return { success: true };
}

export async function addStudentProfile(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Unauthorized' };

  const library = await getActiveLibrary(session);
  if (!library) return { error: "No active library found." };

  const authCheck = await requirePermission(session, library.id, 'students.create');
  if (!authCheck.authorized) {
    return { error: authCheck.error };
  }

  const name = (formData.get("name") as string)?.trim();
  const email = ((formData.get("email") as string) || "").trim();
  const phone = ((formData.get("phone") as string) || "").trim();
  const dobStr = formData.get("dob") as string;
  const gender = formData.get("gender") as string;
  const address = formData.get("address") as string;
  const authId = formData.get("authId") as string;

  if (!name) return { error: "Student name is required" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Invalid email address" };
  if (phone && !/^[0-9+\-\s()]{6,20}$/.test(phone)) return { error: "Invalid phone number" };

  let student = null;
  
  if (authId) {
    student = await prisma.user.findUnique({ where: { authId } });
  }

  const normalizedPhone = phone ? phone.replace(/\s+/g, '') : null;
  
  if (!student && phone) {
    student = await prisma.user.findFirst({ 
      where: { 
        OR: [
          { phone },
          { phone: normalizedPhone },
          { phone: { endsWith: normalizedPhone ? normalizedPhone.slice(-10) : 'XXXXXXXXXX' } }
        ]
      } 
    });
  }
  if (!student && email) {
    student = await prisma.user.findUnique({ where: { email } });
  }

  if (student) {
    const updateData: Prisma.UserUpdateInput = {
      email: email || student.email,
      phone: phone || student.phone,
      authId: authId || student.authId,
    };

    if (!student.digilockerVerified) {
      updateData.name = name;
      updateData.dob = dobStr ? new Date(dobStr) : student.dob;
      updateData.gender = gender || student.gender;
      updateData.address = address || student.address;
    }

    student = await prisma.user.update({
      where: { id: student.id },
      data: updateData
    });
  } else {
    try {
      student = await prisma.user.create({
        data: {
          authId: authId || null,
          role: Role.STUDENT,
          name,
          displayName: name,
          username: await generateInitialUniqueUsername(name, async (c) => !!(await prisma.user.findUnique({ where: { username: c } }))),
          usernameConfirmed: false,
          email: email || null,
          phone: phone || null,
          uniqueId: await generateUniqueId(),
          dob: dobStr ? new Date(dobStr) : null,
          gender: gender || null,
          address: address || null
        }
      });
    } catch (error: unknown) {
      if (isPrismaUniqueError(error)) {
        return { error: "A student with this phone, email, or auth credentials already exists in the system but couldn't be matched." };
      }
      if (isNextControlFlowError(error)) throw error;
      Sentry.captureException(error, { tags: { feature: "create-student" } });
      return { error: "Failed to create student record." };
    }
  }

  await invalidateLibraryRuntimeCache(library.id);
  revalidatePath("/dashboard/students");
  return { success: true, studentId: student.id };
}

export async function addStudentWithBooking(formData: FormData) {
  const session = await getSession();
  if (!session) return { error: 'Unauthorized' };

  const library = await getActiveLibrary(session);
  if (!library) return { error: "No active library found." };

  const authCheck = await requirePermission(session, library.id, 'students.create');
  if (!authCheck.authorized) {
    return { error: authCheck.error };
  }

  const planId = formData.get("planId") as string;
  if (planId) {
    const bookingAuth = await requirePermission(session, library.id, 'bookings.create');
    if (!bookingAuth.authorized) {
      return { error: bookingAuth.error };
    }
  }

  const name = (formData.get("name") as string)?.trim();
  const email = ((formData.get("email") as string) || "").trim();
  const phone = ((formData.get("phone") as string) || "").trim();
  const dobStr = formData.get("dob") as string;
  const gender = formData.get("gender") as string;
  const address = formData.get("address") as string;
  const authId = formData.get("authId") as string;
  const startDateStr = formData.get("startDate") as string;
  const paymentMethod = formData.get("paymentMethod") as string;
  const hasLocker = formData.get("hasLocker") === "true" || formData.get("hasLocker") === "on";
  const standaloneLockerId = formData.get("standaloneLockerId") as string;

  if (!name) return { error: "Student name is required" };
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Invalid email address" };
  if (phone && !/^[0-9+\-\s()]{6,20}$/.test(phone)) return { error: "Invalid phone number" };

  // Create user (handle unique-constraint collisions gracefully)
  let student = null;
  
  if (authId) {
    student = await prisma.user.findUnique({ where: { authId } });
  }

  // Normalize phone to remove spaces for search fallback
  const normalizedPhone = phone ? phone.replace(/\s+/g, '') : null;
  
  if (!student && phone) {
    student = await prisma.user.findFirst({ 
      where: { 
        OR: [
          { phone },
          { phone: normalizedPhone },
          { phone: { endsWith: normalizedPhone ? normalizedPhone.slice(-10) : 'XXXXXXXXXX' } }
        ]
      } 
    });
  }
  if (!student && email) {
    student = await prisma.user.findUnique({ where: { email } });
  }

  if (student) {
    const updateData: Prisma.UserUpdateInput = {
      email: email || student.email,
      phone: phone || student.phone,
      authId: authId || student.authId,
    };

    // If student has done KYC, never overwrite their personal info
    if (!student.digilockerVerified) {
      updateData.name = name;
      updateData.dob = dobStr ? new Date(dobStr) : student.dob;
      updateData.gender = gender || student.gender;
      updateData.address = address || student.address;
    }

    student = await prisma.user.update({
      where: { id: student.id },
      data: updateData
    });
  } else {
    try {
      student = await prisma.user.create({
        data: {
          authId: authId || null,
          role: Role.STUDENT,
          name,
          displayName: name,
          username: await generateInitialUniqueUsername(name, async (c) => !!(await prisma.user.findUnique({ where: { username: c } }))),
          usernameConfirmed: false,
          email: email || null,
          phone: phone || null,
          uniqueId: await generateUniqueId(),
          dob: dobStr ? new Date(dobStr) : null,
          gender: gender || null,
          address: address || null
        }
      });
    } catch (error: unknown) {
      if (isPrismaUniqueError(error)) {
        return { error: "A student with this phone, email, or auth credentials already exists in the system but couldn't be matched." };
      }
      if (isNextControlFlowError(error)) throw error;
      Sentry.captureException(error, { tags: { feature: "create-student" } });
      return { error: "Failed to create student record." };
    }
  }

  // Create booking
  if (planId) {
    const plan = await prisma.plan.findFirst({ where: { id: planId, libraryId: library.id, isActive: true } });
    if (!plan) return { error: "Selected plan is not available for this library." };
    const seatId = formData.get("seatId") as string;

    const isFlexible = plan.type === 'FLEXIBLE';
    if (!isFlexible && (!seatId || seatId === "NONE")) {
      return { error: "Please select a seat for this reserved (fixed-seat) plan." };
    }

    const amountPaidStr = formData.get("amountPaid") as string;
    const amountDueStr = formData.get("amountDue") as string;

    let amountPaidCashPaise: number | undefined = undefined;
    let amountPaidOnlinePaise: number | undefined = undefined;
    let amountDuePaise: number | undefined = undefined;

    if (amountDueStr !== null && amountDueStr !== undefined && amountDueStr !== "") {
      amountDuePaise = Math.max(0, Math.round(parseFloat(amountDueStr) * 100));
    }

    if (amountPaidStr !== null && amountPaidStr !== undefined && amountPaidStr !== "") {
      const parsedPaid = Math.max(0, Math.round(parseFloat(amountPaidStr) * 100));
      if (paymentMethod === "ONLINE") {
        amountPaidOnlinePaise = parsedPaid;
      } else {
        amountPaidCashPaise = parsedPaid;
      }
    }

    try {
      await createManualConfirmedBooking({
        studentId: student.id,
        libraryId: library.id,
        planId: plan.id,
        seatId: isFlexible ? null : seatId,
        hasLocker,
        standaloneLockerId,
        requestedStart: startDateStr ? new Date(startDateStr) : undefined,
        paymentMethod: paymentMethod || "CASH",
        amountPaidCashPaise,
        amountPaidOnlinePaise,
        amountDuePaise,
        source: BookingIntentSource.MANUAL,
        paymentRef: manualPaymentReference(`MANUAL_${paymentMethod || "CASH"}`),
      });

      // Record human-readable staff activity with plan
      await logActivity({
        libraryId: library.id,
        actorId: session.userId,
        actorName: session.phone || "Staff Member",
        actorRole: session.role,
        studentId: student.id,
        studentName: name,
        actionType: "STUDENT_ADDED",
        description: `${name} was added as a student with ${plan.name} plan by ${session.phone || "Staff"}`,
        metadata: { planName: plan.name, seatId },
      });
    } catch (error) {
      if (
        error instanceof BookingAuthorityError
        && error.code === "RESOURCE_TAKEN"
      ) {
        return { error: "Seat is already booked for this duration" };
      }
      if (isNextControlFlowError(error)) throw error;
      Sentry.captureException(error, { tags: { feature: "create-booking-manual" } });
      return {
        error: error instanceof Error ? error.message : "Failed to create booking",
      };
    }
  } else {
    // Record student addition without plan
    await logActivity({
      libraryId: library.id,
      actorId: session.userId,
      actorName: session.phone || "Staff Member",
      actorRole: session.role,
      studentId: student.id,
      studentName: name,
      actionType: "STUDENT_ADDED",
      description: `${name} was enrolled as a student by ${session.phone || "Staff"}`,
    });
  }

  await invalidateLibraryRuntimeCache(library.id);
  revalidatePath("/dashboard/students");
}

export async function extendBookingExact(bookingId: string) {
  const session = await getSession();
  if (!session) return { error: "Unauthorized" };

  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return { error: "Invalid booking" };

  const authCheck = await requirePermission(session, booking.libraryId, 'bookings.edit');
  if (!authCheck.authorized) return { error: authCheck.error };

  try {
    await extendBookingByPlan(bookingId);
  } catch (error) {
    if (
      error instanceof BookingAuthorityError
      && error.code === "RESOURCE_TAKEN"
    ) {
      return { error: "Cannot extend: Seat is already booked for the extended duration" };
    }
    if (isNextControlFlowError(error)) throw error;
    Sentry.captureException(error, { tags: { feature: "extend-booking" } });
    return { error: error instanceof Error ? error.message : "Operation failed" };
  }

  await invalidateLibraryRuntimeCache(booking.libraryId);
  revalidatePath("/dashboard/students");
  return { success: true };
}



export async function renewPlan(
  bookingId: string, 
  paymentMethod: string, 
  newPlanId?: string, 
  newSeatId?: string, 
  startDate?: Date,
  hasLocker?: boolean,
  standaloneLockerId?: string | null,
  operation: 'RENEW' | 'CHANGE_PLAN' = 'RENEW'
) {
  const session = await getSession();
  if (!session) return { error: "Unauthorized" };

  const booking = await prisma.booking.findUnique({ 
    where: { id: bookingId },
    include: { plan: true }
  });
  
  if (!booking) return { error: "Invalid booking" };

  const authCheck = await requirePermission(session, booking.libraryId, 'bookings.create');
  if (!authCheck.authorized) return { error: authCheck.error };

  let targetPlan = booking.plan;
  if (newPlanId && newPlanId !== booking.planId) {
    // Scope the new plan to THIS library and only allow active plans.
    const p = await prisma.plan.findFirst({ where: { id: newPlanId, libraryId: booking.libraryId, isActive: true } });
    if (!p) return { error: "Invalid new plan" };
    targetPlan = p;
  }

  let targetSeatId = booking.seatId;
  if (targetPlan.type === 'FLEXIBLE') {
    targetSeatId = null;
  } else if (newSeatId !== undefined) {
    targetSeatId = newSeatId === "NONE" ? null : newSeatId;
  }

  // Reserved (fixed-seat) plans must renew onto a seat.
  if (targetPlan.type !== 'FLEXIBLE' && !targetSeatId) {
    return { error: "Please select a seat for this reserved (fixed-seat) plan." };
  }

  // A mid-cycle change only applies to a running booking. When it has ended (inactive
  // student), a different plan starts a fresh term at full price, the same as a renewal.
  const now = new Date();
  const isCurrent = booking.status === 'CONFIRMED' && booking.startTime <= now && booking.endTime > now;
  const isPlanChange = isCurrent && (operation === 'CHANGE_PLAN' || (newPlanId !== undefined && newPlanId !== booking.planId));
  const effectiveOperation = isPlanChange ? 'CHANGE_PLAN' : 'RENEW';

  try {
    await createManualConfirmedBooking({
      studentId: booking.studentId,
      libraryId: booking.libraryId,
      planId: targetPlan.id,
      seatId: targetSeatId,
      sourceBookingId: booking.id,
      operation: effectiveOperation,
      standaloneLockerId: standaloneLockerId !== undefined ? standaloneLockerId : booking.standaloneLockerId,
      hasLocker: hasLocker !== undefined ? hasLocker : booking.hasLocker,
      requestedStart: startDate,
      source: effectiveOperation === 'CHANGE_PLAN' ? BookingIntentSource.MANUAL : BookingIntentSource.RENEWAL,
      paymentRef: manualPaymentReference(`${effectiveOperation}_${paymentMethod}`),
    });
  } catch (error) {
    if (
      error instanceof BookingAuthorityError
      && error.code === "RESOURCE_TAKEN"
    ) {
      return { error: isPlanChange ? "Cannot change plan: Seat or locker is already booked for this period" : "Cannot renew: Seat is already booked for the extended duration" };
    }
    return { error: error instanceof Error ? error.message : "Operation failed" };
  }

  // Record human-readable staff activity
  const studentUser = await prisma.user.findUnique({ where: { id: booking.studentId }, select: { name: true } });
  const description = isPlanChange
    ? `Changed ${studentUser?.name || "student"}'s plan to ${targetPlan.name} from ${booking.plan.name}`
    : `Renewed membership for ${studentUser?.name || "student"} with ${targetPlan.name} plan`;

  await logActivity({
    libraryId: booking.libraryId,
    actorId: session.userId,
    actorName: session.phone || "Staff Member",
    actorRole: session.role,
    studentId: booking.studentId,
    studentName: studentUser?.name || "Student",
    actionType: isPlanChange ? "PLAN_CHANGED" : "RENEWAL_COMPLETED",
    description,
    metadata: { oldPlan: booking.plan.name, newPlan: targetPlan.name },
  });

  await invalidateLibraryRuntimeCache(booking.libraryId);
  revalidatePath("/dashboard/students");
  return { success: true };
}

export async function searchActiveStudents(query?: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  const library = await getActiveLibrary(session);
  if (!library) return { error: 'Library not found' };
  const libraryId = library.id;

  try {
    const trimmed = query?.trim();
    const students = await prisma.user.findMany({
      where: {
        bookings: {
          some: {
            libraryId,
          }
        },
        ...(trimmed ? {
          OR: [
            { name: { contains: trimmed, mode: 'insensitive' } },
            { phone: { contains: trimmed, mode: 'insensitive' } },
            { uniqueId: { contains: trimmed, mode: 'insensitive' } },
            { rfidTag: { contains: trimmed, mode: 'insensitive' } },
          ]
        } : {})
      },
      select: {
        id: true,
        name: true,
        phone: true,
        uniqueId: true,
        rfidTag: true,
        bookings: {
          where: { libraryId },
          orderBy: { endTime: 'desc' },
          take: 1,
          select: { endTime: true }
        }
      },
      orderBy: { name: 'asc' },
      take: 200
    });

    return { success: true, students };
  } catch (error) {
    console.error("Failed to fetch students for RFID:", error);
    return { error: 'Failed to fetch students' };
  }
}

/**
 * Downloads the lightweight student directory for instant zero-latency client search (Fuse.js)
 * Intentionally excludes heavy image binaries/profile photos to keep payload < 100 KB.
 */
export async function getAllStudentsLightweight(explicitLibraryId?: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized', bookings: [] };
  }

  const library = explicitLibraryId
    ? await prisma.library.findUnique({ where: { id: explicitLibraryId } })
    : await getActiveLibrary(session);

  if (!library) return { error: 'Library not found', bookings: [] };
  if (explicitLibraryId && !(await hasPermission(session, library.id, 'students.view'))) {
    return { error: 'Unauthorized', bookings: [] };
  }

  try {
    const rawBookings = await prisma.booking.findMany({
      where: { libraryId: library.id },
      orderBy: { createdAt: 'desc' },
      include: {
        student: {
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            uniqueId: true,
            rfidTag: true,
            crmNote: true,
            isExpiredLead: true,
            profilePhotoUrl: true,
            gender: true,
            dob: true,
            address: true,
            digilockerVerified: true,
            kycAadhaarStatus: true,
          },
        },
        plan: {
          select: {
            id: true,
            name: true,
            type: true,
            price: true,
            discount: true,
          },
        },
        seat: {
          select: {
            id: true,
            name: true,
          },
        },
        standaloneLocker: {
          select: {
            id: true,
            name: true,
            price: true,
          },
        },
      },
    });

    return { success: true, bookings: rawBookings };
  } catch (error) {
    console.error('[getAllStudentsLightweight] Failed to fetch:', error);
    return { error: 'Failed to fetch directory', bookings: [] };
  }
}

export async function getStudentProfile(studentId: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  const library = await getActiveLibrary(session);
  if (!library) return { error: 'Library not found' };
  const libraryId = library.id;

  try {
    const student = await prisma.user.findUnique({
      where: { id: studentId },
      include: {
        bookings: {
          where: { libraryId },
          include: { plan: true },
          orderBy: { createdAt: 'desc' }
        },
        entryLogs: {
          where: { libraryId },
          orderBy: { timestamp: 'asc' }
        },
        checkins: {
          where: { libraryId },
          orderBy: { timestamp: 'asc' }
        }
      }
    });

    if (!student) return { error: 'Student not found' };

    // Library scoping: Student must have a booking in this library (unless super admin)
    const hasLibraryEnrollment = student.bookings.length > 0;
    if (!hasLibraryEnrollment && session.role !== 'ADMIN') {
      return { error: 'Access Denied: Student is not registered in your library.' };
    }

    // Check if librarian has an approved, unexpired extra-access grant (valid for 7 days)
    const extraGrant = await getActiveGrantForLibrarian(studentId, libraryId);
    const serialized = serializeStudentForLibrarian(student, extraGrant);

    return {
      success: true,
      student: {
        ...serialized,
        bookings: student.bookings,
        entryLogs: student.entryLogs,
        checkins: student.checkins,
      },
    };
  } catch (error) {
    console.error("Failed to fetch student profile:", error);
    return { error: 'Failed to fetch student profile' };
  }
}

export async function createOfflineStudentWithRFID(libraryId: string, name: string, rfidTag: string, gender?: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  let effectiveLibId = libraryId;
  if (!effectiveLibId) {
    const activeLib = await getActiveLibrary(session);
    if (!activeLib) return { error: 'Library not found' };
    effectiveLibId = activeLib.id;
  }

  if (session.role === 'RECEPTIONIST') {
    if (!session.employerLibraryId || session.employerLibraryId !== effectiveLibId) {
      return { error: 'Unauthorized' };
    }
  } else if (session.role === 'LIBRARIAN') {
    const controlled = await prisma.library.findFirst({
      where: { id: effectiveLibId, librarianId: session.userId }
    });
    if (!controlled) return { error: 'Unauthorized' };
  }

  try {
    // Generate a unique 6-char ID
    let uniqueId = Math.random().toString(36).substring(2, 8).toUpperCase();
    
    // Ensure uniqueness
    let exists = await prisma.user.findUnique({ where: { uniqueId } });
    while (exists) {
      uniqueId = Math.random().toString(36).substring(2, 8).toUpperCase();
      exists = await prisma.user.findUnique({ where: { uniqueId } });
    }

    const newStudent = await prisma.user.create({
      data: {
        name,
        displayName: name,
        username: await generateInitialUniqueUsername(name, async (c) => !!(await prisma.user.findUnique({ where: { username: c } }))),
        usernameConfirmed: false,
        gender,
        uniqueId,
        rfidTag,
        role: "STUDENT"
      }
    });

    // Create an initial active booking for the student in this library if a plan exists
    const oneYearFromNow = new Date();
    oneYearFromNow.setFullYear(oneYearFromNow.getFullYear() + 1);

    const defaultPlan = await prisma.plan.findFirst({
      where: { libraryId: effectiveLibId, isActive: true },
      select: { id: true }
    });

    if (defaultPlan) {
      await prisma.booking.create({
        data: {
          studentId: newStudent.id,
          libraryId: effectiveLibId,
          planId: defaultPlan.id,
          status: 'CONFIRMED',
          startTime: new Date(),
          endTime: oneYearFromNow,
        }
      });
    }

    // We successfully created the student and assigned the RFID.
    // Now we must generate the PROVISION hardware QR so the door scanner learns this new RFID.
    // ADD_RFID requires an expiration timestamp (0 means never expires for the scanner itself)
    const { generateRFIDCommandQR } = await import("./hardware-actions");
    const qrResult = await generateRFIDCommandQR(newStudent.id, "ADD_RFID", rfidTag, 0);

    if (qrResult.error) {
      return { error: qrResult.error };
    }

    // Update any pending EntryLog records for this RFID
    try {
      await prisma.entryLog.updateMany({
        where: {
          libraryId: effectiveLibId,
          reason: `Unregistered RFID: ${rfidTag}`,
        },
        data: {
          userId: newStudent.id,
          reason: `Assigned RFID: ${rfidTag}`,
        }
      });
    } catch (e) {
      console.warn("[createOfflineStudentWithRFID] Failed to update EntryLogs:", e);
    }

    // Queue SYNC_SNAPSHOT on active relays
    try {
      const activeRelays = await prisma.relay.findMany({
        where: { libraryId: effectiveLibId, status: "ONLINE" },
        select: { id: true }
      });
      for (const r of activeRelays) {
        const cmdObj = {
          cmdId: `sync-${Date.now()}`,
          action: "SYNC_SNAPSHOT",
          status: "QUEUED",
          createdAt: Date.now()
        };
        await prisma.relay.update({
          where: { id: r.id },
          data: { pendingCommand: JSON.stringify(cmdObj) }
        });
      }
    } catch (e) {
      console.warn("[createOfflineStudentWithRFID] Failed to queue SYNC_SNAPSHOT:", e);
    }

    await invalidateStudentsCache(effectiveLibId);
    await invalidateLibraryRuntimeCache(effectiveLibId);
    try {
      revalidatePath("/dashboard");
      revalidatePath("/dashboard/students");
    } catch {
      // Safe when called outside Next.js request context
    }

    // Realtime broadcast to update dashboard live logs
    const { broadcastScannerUpdate } = await import("@/lib/realtime-publisher");
    await broadcastScannerUpdate(effectiveLibId, {
      type: "RFID_ASSIGNED",
      studentId: newStudent.id,
      studentName: newStudent.name,
      rfidTag,
    }).catch(() => {});

    return { success: true, student: newStudent, qrPayload: qrResult.qrPayload };
  } catch (error: unknown) {
    console.error("Failed to create offline student:", error);
    if (isPrismaUniqueError(error, "rfidTag")) {
      return { error: 'This RFID tag is already assigned to another user.' };
    }
    if (isNextControlFlowError(error)) throw error;
    Sentry.captureException(error, { tags: { feature: "create-offline-student" } });
    return { error: 'Failed to create student' };
  }
}

export async function getUserBasicDetails(userId: string, libraryId: string) {
  try {
    // Staff-only, and scoped to a library the caller actually controls. This
    // stops anonymous / cross-library PII enumeration by UUID.
    const session = await getSession();
    if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
      return { error: 'Unauthorized' };
    }
    if (!libraryId) return { error: 'Unauthorized' };

    if (session.role === 'RECEPTIONIST') {
      if (!session.employerLibraryId || session.employerLibraryId !== libraryId) {
        return { error: 'Unauthorized' };
      }
    } else if (session.role === 'LIBRARIAN') {
      const controlled = await prisma.library.findFirst({
        where: { id: libraryId, librarianId: session.userId },
        select: { id: true },
      });
      if (!controlled) return { error: 'Unauthorized' };
    }

    // The target must have activity at this library (a booking or an entry log),
    // so a librarian can't read details for arbitrary users.
    const [hasBooking, hasEntry] = await Promise.all([
      prisma.booking.findFirst({ where: { studentId: userId, libraryId }, select: { id: true } }),
      prisma.entryLog.findFirst({ where: { userId, libraryId }, select: { id: true } }),
    ]);
    if (!hasBooking && !hasEntry) return { error: 'Not found' };

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        gender: true
      }
    });
    if (!user) return { error: 'User not found' };
    return { success: true, user };
  } catch {
    return { error: 'Failed to fetch user details' };
  }
}
export async function searchStudentsGlobal(query: string) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  const libraryId = session.role === 'RECEPTIONIST' ? session.employerLibraryId : (
    await prisma.library.findFirst({ where: session.role === 'ADMIN' ? {} : { librarianId: session.userId } })
  )?.id;

  if (!libraryId) return { error: 'Library not found' };

  if (!query || query.trim().length < 2) return { students: [] };

  const students = await prisma.user.findMany({
    where: {
      bookings: {
        some: { libraryId }
      },
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { phone: { contains: query } },
        { uniqueId: { contains: query, mode: 'insensitive' } }
      ]
    },
    include: {
      bookings: {
        where: { libraryId, status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] } },
        include: { plan: true, seat: true }
      }
    },
    take: 5
  });

  return { students };
}

export async function updateBookingStartDate(bookingId: string, newStartDate: Date) {
  const session = await getSession();
  if (!session) return { error: 'Unauthorized' };

  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking) return { error: 'Invalid booking' };

  const authCheck = await requirePermission(session, booking.libraryId, 'bookings.edit');
  if (!authCheck.authorized) return { error: authCheck.error };

  try {
    await rescheduleBooking(bookingId, newStartDate);
  } catch (error) {
    if (
      error instanceof BookingAuthorityError
      && error.code === "RESOURCE_TAKEN"
    ) {
      return { error: "Seat is already occupied during these new dates." };
    }
    return { error: error instanceof Error ? error.message : "Operation failed" };
  }

  await invalidateLibraryRuntimeCache(booking.libraryId);
  revalidatePath('/dashboard/students');
  return { success: true };
}
export async function getLibraryPlansForCmdk() {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  const libraryId = session.role === 'RECEPTIONIST' ? session.employerLibraryId : (
    await prisma.library.findFirst({ where: session.role === 'ADMIN' ? {} : { librarianId: session.userId } })
  )?.id;

  if (!libraryId) return { error: 'Library not found' };

  const plans = await prisma.plan.findMany({
    where: { libraryId, isActive: true },
    orderBy: { price: 'asc' }
  });

  return { plans };
}

export async function getLibraryContext() {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  const libraryId = session.role === 'RECEPTIONIST' ? session.employerLibraryId : (
    await prisma.library.findFirst({ where: session.role === 'ADMIN' ? {} : { librarianId: session.userId } })
  )?.id;

  if (!libraryId) return { error: 'Library not found' };
  
  return { libraryId };
}

export async function updateCrmNote(studentId: string, note: string, isExpiredLead?: boolean) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { success: false, message: "Unauthorized" };
  }
  if (isExpiredLead === true && !note.trim()) {
    return { success: false, message: "Add a note before marking as inactive." };
  }

  try {
    await prisma.user.update({
      where: { id: studentId },
      data: {
        crmNote: note,
        ...(isExpiredLead !== undefined ? { isExpiredLead } : {})
      }
    });

    const studentBooking = await prisma.booking.findFirst({
      where: { studentId },
      select: { libraryId: true },
      orderBy: { createdAt: "desc" },
    });
    if (studentBooking?.libraryId) {
      await invalidateStudentsCache(studentBooking.libraryId);
    }
    
    revalidatePath("/dashboard/students");
    return { success: true };
  } catch (error: any) {
    console.error("Failed to update CRM note:", error);
    return { success: false, message: "Internal server error" };
  }
}

export async function collectDues(bookingId: string, additionalCashPaise: number, additionalOnlinePaise: number) {
  const session = await getSession();
  if (!session || (session.role !== 'LIBRARIAN' && session.role !== 'ADMIN' && session.role !== 'RECEPTIONIST')) {
    return { error: 'Unauthorized' };
  }

  try {
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId }
    });

    if (!booking) {
      return { error: 'Booking not found' };
    }

    const currentDue = booking.amountDuePaise || 0;
    const paymentTotal = additionalCashPaise + additionalOnlinePaise;
    const newDue = Math.max(0, currentDue - paymentTotal);

    let updatedBooking: any;
    await prisma.$transaction(async (tx) => {
      updatedBooking = await tx.booking.update({
        where: { id: bookingId },
        data: {
          amountPaidCashPaise: (booking.amountPaidCashPaise || 0) + additionalCashPaise,
          amountPaidOnlinePaise: (booking.amountPaidOnlinePaise || 0) + additionalOnlinePaise,
          amountDuePaise: newDue
        }
      });

      const studentUser = await tx.user.findUnique({
        where: { id: booking.studentId },
        select: { name: true },
      });
      const paidRupees = paymentTotal / 100;
      await logActivity({
        libraryId: booking.libraryId,
        actorId: session.userId,
        actorName: session.phone || "Staff Member",
        actorRole: session.role,
        studentId: booking.studentId,
        studentName: studentUser?.name || "Student",
        actionType: "DUES_COLLECTED",
        description: `Collected ₹${paidRupees} dues (${additionalCashPaise > 0 ? "Cash" : "Online"}) from ${studentUser?.name || "student"}`,
        metadata: { additionalCashPaise, additionalOnlinePaise, newDue },
      }, tx);
    });

    await invalidateStudentsCache(booking.libraryId);
    revalidatePath("/dashboard/students");
    revalidatePath("/dashboard/financials");
    revalidatePath("/dashboard/history");
    
    return { success: true, booking: updatedBooking };
  } catch (error) {
    console.error("Failed to collect dues:", error);
    return { error: 'Failed to collect dues' };
  }
}

export async function checkStudentOverstayAction(libraryId: string) {
  const session = await getSession();
  if (!session) return { success: false, error: 'Unauthorized' };

  try {
    const { checkDurationAndNotify } = await import("@/lib/notification-utils");
    const result = await checkDurationAndNotify(session.userId, libraryId);
    return { success: true, ...result };
  } catch (error) {
    console.error("Failed to check overstay:", error);
    return { success: false, error: "Internal error" };
  }
}
