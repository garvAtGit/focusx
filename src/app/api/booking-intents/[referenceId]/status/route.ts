import { NextResponse } from "next/server"
import prisma from "@/lib/prisma"
import { getSession } from "@/app/actions/auth-actions"
import { isRecentCheckout, reconcileMobilePayment } from "@/lib/mobile-payment-recovery"

const PENDING_ONLINE = new Set(["HOLDING", "AWAITING_PAYMENT", "EXPIRED", "CANCELLED"])

export async function GET(
  request: Request,
  context: { params: Promise<{ referenceId: string }> },
) {
  const session = await getSession()
  if (!session?.userId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const { referenceId } = await context.params

  // The status page asks for a provider check a few times while it waits.
  // A missed webhook then can't leave a paid student stuck on "processing".
  if (new URL(request.url).searchParams.get("reconcile") === "1") {
    const pending = await prisma.bookingIntent.findFirst({
      where: { referenceId, studentId: session.userId },
    })
    if (pending?.providerLinkId && PENDING_ONLINE.has(pending.status) && isRecentCheckout(pending.createdAt)) {
      await reconcileMobilePayment({ ...pending, holdExpiresAt: null }).catch(() => undefined)
    }
  }

  const intent = await prisma.bookingIntent.findFirst({
    where: {
      referenceId,
      studentId: session.userId,
    },
    select: {
      status: true,
      bookingId: true,
      failureReason: true,
      updatedAt: true,
    },
  })
  if (!intent) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json(intent, {
    headers: { "Cache-Control": "private, no-store" },
  })
}
