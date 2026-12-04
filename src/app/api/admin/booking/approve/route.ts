import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { getSession } from "@/app/actions/auth-actions";
import { hasPermission } from "@/lib/permissions";
import {
  BookingAuthorityError,
  confirmPendingReceptionBooking,
} from "@/lib/booking-authority";
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    if (!session || !['LIBRARIAN', 'RECEPTIONIST', 'ADMIN'].includes(session.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { bookingId, paymentMethod, amountPaidCashPaise, amountPaidOnlinePaise, amountDuePaise, startDate } = await req.json();

    if (!bookingId || !paymentMethod) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { plan: true, library: true }
    });

    if (!booking) {
      return NextResponse.json({ error: 'Booking not found' }, { status: 404 });
    }

    // Owner, admin, or staff granted 'bookings.approve' for this library.
    if (!(await hasPermission(session, booking.libraryId, 'bookings.approve'))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (booking.status !== 'PENDING_PAYMENT') {
      return NextResponse.json({ error: 'Booking is not pending' }, { status: 400 });
    }

    const updatedBooking = await confirmPendingReceptionBooking(
      bookingId,
      paymentMethod,
      {
        amountPaidCashPaise: typeof amountPaidCashPaise === 'number' ? amountPaidCashPaise : undefined,
        amountPaidOnlinePaise: typeof amountPaidOnlinePaise === 'number' ? amountPaidOnlinePaise : undefined,
        amountDuePaise: typeof amountDuePaise === 'number' ? amountDuePaise : undefined,
        startDate: typeof startDate === 'string' && startDate ? startDate : undefined,
      }
    );
    await invalidateLibraryRuntimeCache(updatedBooking.libraryId);

    return NextResponse.json({ success: true, booking: updatedBooking });
  } catch (error: unknown) {
    console.error("Booking Approval Error:", error);
    if (error instanceof BookingAuthorityError) {
      const status = error.code === "RESOURCE_TAKEN" ? 409 : 400;
      return NextResponse.json({ error: error.message }, { status });
    }
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
