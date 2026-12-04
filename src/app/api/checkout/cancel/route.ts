import { NextResponse } from "next/server";
import { getSession } from "@/app/actions/auth-actions";
import { adminAuth } from "@/lib/firebase/firebaseAdmin";
import prisma from "@/lib/prisma";
import { cancelStudentPendingBooking } from "@/lib/booking-authority";
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache";
import { isRecentCheckout, reconcileMobilePayment } from "@/lib/mobile-payment-recovery";

export async function POST(req: Request) {
  try {
    const session = await getSession();
    let authUserId = session?.userId;

    const body = await req.json().catch(() => ({}));
    const { bookingId, referenceId, libraryId, idToken } = body;

    if (!session && idToken && adminAuth) {
      try {
        const decoded = await adminAuth.verifyIdToken(idToken, true);
        const user = await prisma.user.findUnique({ where: { authId: decoded.uid } });
        if (user) authUserId = user.id;
      } catch (e) {
        console.error("Token verification failed in cancel checkout", e);
      }
    }

    if (!authUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // The library page calls this on every page show, with only a library id,
    // to free a seat held by an abandoned online checkout. That call must never
    // cancel a pay-at-reception request, and must first ask Razorpay whether
    // the checkout was actually paid (a student who paid and pressed back keeps it).
    if (!bookingId && !referenceId) {
      const abandoned = await prisma.bookingIntent.findFirst({
        where: {
          studentId: authUserId,
          ...(libraryId ? { libraryId } : {}),
          source: "RAZORPAY",
          status: { in: ["HOLDING", "AWAITING_PAYMENT"] },
        },
        orderBy: { createdAt: "desc" },
      });
      if (!abandoned) return NextResponse.json({ success: true, result: { success: false } });
      if (abandoned.providerLinkId && isRecentCheckout(abandoned.createdAt)) {
        await reconcileMobilePayment({ ...abandoned, holdExpiresAt: null }).catch(() => undefined);
      }
      const result = await cancelStudentPendingBooking({
        studentId: authUserId,
        referenceId: abandoned.referenceId,
      }).catch(() => ({ success: false }));
      if (libraryId) await invalidateLibraryRuntimeCache(libraryId);
      return NextResponse.json({ success: true, result });
    }

    if (typeof referenceId === "string") {
      const intent = await prisma.bookingIntent.findUnique({ where: { referenceId } });
      if (intent && intent.studentId === authUserId && intent.providerLinkId && isRecentCheckout(intent.createdAt)) {
        await reconcileMobilePayment({ ...intent, holdExpiresAt: null }).catch(() => undefined);
      }
    }

    const result = await cancelStudentPendingBooking({
      studentId: authUserId,
      bookingId,
      referenceId,
      libraryId,
    });

    if (libraryId) {
      await invalidateLibraryRuntimeCache(libraryId);
    }

    return NextResponse.json({ success: true, result });
  } catch (error: unknown) {
    console.error("Cancel checkout error:", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Failed to cancel checkout" },
      { status: 500 }
    );
  }
}
