import crypto from "crypto"
import { BookingIntentStatus } from "@prisma/client"
import { NextResponse } from "next/server"
import * as Sentry from "@sentry/nextjs"
import { isNextControlFlowError } from "@/lib/sentry-utils"
import prisma from "@/lib/prisma"
import {
  BookingAuthorityError,
  cancelBookingIntentByReference,
  confirmOnlinePayment,
  enqueueUnmatchedPaymentRefund,
  attachPaidLocker,
} from "@/lib/booking-authority"
import { invalidateLibraryRuntimeCache } from "@/lib/library-cache"
import { notifyLibraryNear } from "@/lib/librarynear"
import { reconcileRefundStatus } from "@/lib/refund-worker"

type PaymentLinkEntity = {
  id?: string
  reference_id?: string
  status?: string
  notes?: Record<string, unknown>
}

type PaymentEntity = {
  id?: string
  amount?: number
  currency?: string
  status?: string
  created_at?: number
  order_id?: string | null
  captured?: boolean
  notes?: Record<string, unknown> | unknown[]
}

function noteValue(notes: unknown, key: string): string | null {
  if (!notes || typeof notes !== "object" || Array.isArray(notes)) return null
  const value = (notes as Record<string, unknown>)[key]
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  return typeof value === "string" && value.length > 0 ? value : null
}

/** A paid "add a locker" link. These links carry no booking reference, only notes. */
async function handleLockerPayment(
  notes: unknown,
  payment: PaymentEntity,
): Promise<string> {
  const bookingId = noteValue(notes, "bookingId")
  const paymentId = payment.id
  const amountPaise = Number(payment.amount)
  if (!bookingId || !paymentId || !Number.isFinite(amountPaise) || !payment.currency) return "ignored"
  const prorated = Number(noteValue(notes, "proratedAmount"))
  const result = await attachPaidLocker({
    paymentId,
    amountPaise,
    currency: payment.currency,
    bookingId,
    standaloneLockerId: noteValue(notes, "standaloneLockerId"),
    attachedLocker: noteValue(notes, "attachedLocker") === "true",
    expectedAmountPaise: Number.isFinite(prorated) && prorated > 0 ? Math.round(prorated * 100) : null,
  })
  if (result.status === "ATTACHED") await invalidateLibraryRuntimeCache(result.libraryId)
  return result.status.toLowerCase()
}

type AccountEntity = {
  id?: string
}

type RefundEntity = {
  id?: string
  payment_id?: string
  amount?: number
  currency?: string
  status?: "pending" | "processed" | "failed"
  receipt?: string | null
  notes?: Record<string, unknown>
}

type OrderEntity = {
  id?: string
  receipt?: string
  status?: string
}

type RazorpayWebhookEvent = {
  event?: string
  payload?: {
    payment_link?: { entity?: PaymentLinkEntity }
    order?: { entity?: OrderEntity }
    payment?: { entity?: PaymentEntity }
    account?: { entity?: AccountEntity }
    refund?: { entity?: RefundEntity }
  }
}

function signaturesMatch(expectedHex: string, providedHex: string): boolean {
  const expected = Buffer.from(expectedHex, "hex")
  const provided = Buffer.from(providedHex, "hex")
  return expected.length === provided.length && crypto.timingSafeEqual(expected, provided)
}

async function recordProcessedEvent(
  eventId: string,
  eventType: string,
  payloadHash: string,
): Promise<void> {
  await prisma.processedWebhookEvent.upsert({
    where: { id: eventId },
    create: {
      id: eventId,
      eventType,
      payloadHash,
    },
    update: {},
  })
}

async function updateKycStatus(
  accountId: string,
  status: "APPROVED" | "REJECTED",
): Promise<void> {
  const libraries = await prisma.library.findMany({
    where: { paymentAccountId: accountId },
    select: { id: true },
  })
  await prisma.library.updateMany({
    where: { paymentAccountId: accountId },
    data: { kycStatus: status },
  })
  await Promise.all(
    libraries.map(({ id }) => invalidateLibraryRuntimeCache(id)),
  )
  libraries.forEach(({ id }) => notifyLibraryNear(id))
}

export async function POST(req: Request) {
  const rawBody = await req.text()
  const signature = req.headers.get("x-razorpay-signature")
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET
  if (!webhookSecret || !signature) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const expectedSignature = crypto
    .createHmac("sha256", webhookSecret)
    .update(rawBody)
    .digest("hex")
  if (!signaturesMatch(expectedSignature, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 })
  }

  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex")
  const eventId = req.headers.get("x-razorpay-event-id") ?? payloadHash

  try {
    const existing = await prisma.processedWebhookEvent.findUnique({
      where: { id: eventId },
      select: { id: true, payloadHash: true },
    })
    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        return NextResponse.json(
          { error: "Webhook event ID payload mismatch" },
          { status: 409 },
        )
      }
      return NextResponse.json({ status: "duplicate" })
    }

    const event = JSON.parse(rawBody) as RazorpayWebhookEvent
    const eventType = event.event ?? "unknown"

    if (
      eventType === "account.instantiated"
      || eventType === "account.funds_cleared"
      || eventType === "account.activated"
      || eventType === "account.rejected"
    ) {
      const accountId = event.payload?.account?.entity?.id
      if (accountId) {
        await updateKycStatus(
          accountId,
          eventType === "account.rejected" ? "REJECTED" : "APPROVED",
        )
      }
      await recordProcessedEvent(eventId, eventType, payloadHash)
      return NextResponse.json({ status: "ok" })
    }

    if (
      eventType === "refund.created"
      || eventType === "refund.processed"
      || eventType === "refund.failed"
    ) {
      const refund = event.payload?.refund?.entity
      const providerRefundId = refund?.id
      const paymentId = refund?.payment_id
      const amountPaise = Number(refund?.amount)
      const currency = refund?.currency
      const status = refund?.status
      if (
        !providerRefundId
        || !paymentId
        || !Number.isFinite(amountPaise)
        || !currency
        || !status
      ) {
        return NextResponse.json(
          { error: "Incomplete refund payload" },
          { status: 400 },
        )
      }

      const refundTaskId =
        typeof refund.notes?.refundTaskId === "string"
          ? refund.notes.refundTaskId
          : refund.receipt
      const matched = await reconcileRefundStatus({
        providerRefundId,
        paymentId,
        amountPaise,
        currency,
        status,
        refundTaskId,
      })
      await recordProcessedEvent(eventId, eventType, payloadHash)
      return NextResponse.json({
        status: matched ? "ok" : "ignored",
      })
    }

    // A locker add-on link: attach the locker (or queue a refund), once per payment.
    if (
      eventType === "payment_link.paid"
      && noteValue(event.payload?.payment_link?.entity?.notes, "type") === "ADD_LOCKER"
      && event.payload?.payment?.entity?.status === "captured"
    ) {
      const status = await handleLockerPayment(
        event.payload?.payment_link?.entity?.notes,
        event.payload.payment.entity,
      )
      await recordProcessedEvent(eventId, eventType, payloadHash)
      return NextResponse.json({ status })
    }

    // Razorpay sends payment.captured first and the order "paid" event later,
    // sometimes much later. Act on whichever arrives first. It matches app
    // checkouts by order id; website links carry no order id we store, so they
    // are left to payment_link.paid. A payment it can't match is ignored here;
    // a matched one gets the same decision the "paid" event would make
    // (including a refund on a wrong amount or a seat clash).
    if (eventType === "payment.captured") {
      const payment = event.payload?.payment?.entity
      const paidAmountPaise = Number(payment?.amount)
      const paidAtSeconds = Number(payment?.created_at)
      if (
        !payment?.id
        || payment.status !== "captured"
        || !payment.currency
        || !Number.isFinite(paidAmountPaise)
        || !Number.isFinite(paidAtSeconds)
      ) {
        await recordProcessedEvent(eventId, eventType, payloadHash)
        return NextResponse.json({ status: "ignored" })
      }
      if (noteValue(payment.notes, "type") === "ADD_LOCKER") {
        const status = await handleLockerPayment(payment.notes, payment)
        await recordProcessedEvent(eventId, eventType, payloadHash)
        return NextResponse.json({ status })
      }
      const intentIdNote = noteValue(payment.notes, "bookingIntentId")
      const intent = await prisma.bookingIntent.findFirst({
        where: payment.order_id
          ? { OR: [{ providerOrderId: payment.order_id }, ...(intentIdNote ? [{ id: intentIdNote }] : [])] }
          : intentIdNote ? { id: intentIdNote } : { id: "__none__" },
        select: { referenceId: true, providerOrderId: true },
      })
      if (!intent) {
        await recordProcessedEvent(eventId, eventType, payloadHash)
        return NextResponse.json({ status: "ignored" })
      }
      try {
        const result = await confirmOnlinePayment({
          referenceId: intent.referenceId,
          providerOrderId: intent.providerOrderId && payment.order_id ? payment.order_id : undefined,
          paymentId: payment.id,
          paidAmountPaise,
          paidAt: new Date(paidAtSeconds * 1000),
          currency: payment.currency,
        })
        if (result.status === "CONFIRMED") {
          await invalidateLibraryRuntimeCache(result.booking.libraryId)
        }
        await recordProcessedEvent(eventId, eventType, payloadHash)
        return NextResponse.json({
          status: result.status === "CONFIRMED" ? "confirmed" : "refund_pending",
        })
      } catch (error) {
        if (error instanceof BookingAuthorityError) {
          await recordProcessedEvent(eventId, eventType, payloadHash)
          return NextResponse.json({ status: "ignored", reason: error.code })
        }
        throw error
      }
    }

    if (eventType === "payment_link.paid" || eventType === "order.paid") {
      const paymentLink = event.payload?.payment_link?.entity
      const order = event.payload?.order?.entity
      const payment = event.payload?.payment?.entity
      const referenceId = paymentLink?.reference_id ?? order?.receipt
      const providerLinkId = paymentLink?.id
      const providerOrderId = order?.id
      const paymentId = payment?.id
      const paidAmountPaise = Number(payment?.amount)
      const currency = payment?.currency
      const paidAtSeconds = Number(payment?.created_at)

      if (
        !referenceId
        || (!providerLinkId && !providerOrderId)
        || !paymentId
        || !Number.isFinite(paidAmountPaise)
        || !currency
        || !Number.isFinite(paidAtSeconds)
        || payment?.status !== "captured"
        || (eventType === "payment_link.paid" && paymentLink?.status !== "paid")
        || (eventType === "order.paid" && order?.status !== "paid")
      ) {
        return NextResponse.json(
          { error: "Incomplete paid payload" },
          { status: 400 },
        )
      }

      let result: Awaited<ReturnType<typeof confirmOnlinePayment>>
      try {
        result = await confirmOnlinePayment({
          referenceId,
          providerLinkId,
          providerOrderId,
          paymentId,
          paidAmountPaise,
          paidAt: new Date(paidAtSeconds * 1000),
          currency,
        })
      } catch (error) {
        if (
          error instanceof BookingAuthorityError
          && error.code === "INTENT_NOT_FOUND"
        ) {
          const queued = await enqueueUnmatchedPaymentRefund({
            paymentId,
            amountPaise: paidAmountPaise,
            currency,
            reason: "BOOKING_INTENT_NOT_FOUND",
          })
          await recordProcessedEvent(eventId, eventType, payloadHash)
          return NextResponse.json({
            status: queued ? "refund_pending" : "ignored",
            reason: error.code,
          })
        }
        if (
          error instanceof BookingAuthorityError
          && error.code === "PAYMENT_ALREADY_USED"
        ) {
          await recordProcessedEvent(eventId, eventType, payloadHash)
          return NextResponse.json({ status: "ignored", reason: error.code })
        }
        throw error
      }

      if (result.status === "CONFIRMED") {
        await invalidateLibraryRuntimeCache(result.booking.libraryId)
      }
      await recordProcessedEvent(eventId, eventType, payloadHash)
      return NextResponse.json({
        status: result.status === "CONFIRMED" ? "confirmed" : "refund_pending",
      })
    }

    if (
      eventType === "payment_link.expired"
      || eventType === "payment_link.cancelled"
    ) {
      const referenceId = event.payload?.payment_link?.entity?.reference_id
      if (referenceId) {
        await cancelBookingIntentByReference(
          referenceId,
          eventType === "payment_link.expired"
            ? "PAYMENT_LINK_EXPIRED"
            : "PAYMENT_LINK_CANCELLED",
          eventType === "payment_link.expired"
            ? BookingIntentStatus.EXPIRED
            : BookingIntentStatus.CANCELLED,
        )
      }
      await recordProcessedEvent(eventId, eventType, payloadHash)
      return NextResponse.json({ status: "ok" })
    }

    if (eventType === "payment.failed") {
      const payment = event.payload?.payment?.entity as any;
      const paymentId = payment?.id;
      const notes = payment?.notes;
      const studentId = notes?.student_id || notes?.studentId;
      const reason = payment?.error_description || payment?.error_reason;

      if (paymentId && studentId) {
        try {
          const { notifyPaymentFailed } = await import("@/lib/notification-triggers");
          await notifyPaymentFailed({
            paymentId,
            studentId,
            amountPaise: Number(payment?.amount),
            reason,
          });
        } catch (notifErr) {
          console.warn("[RazorpayWebhook] Payment failed notification warning:", notifErr);
        }
      }
      await recordProcessedEvent(eventId, eventType, payloadHash);
      return NextResponse.json({ status: "handled_failure" });
    }

    await recordProcessedEvent(eventId, eventType, payloadHash)
    return NextResponse.json({ status: "ignored" })
  } catch (error) {
    if (isNextControlFlowError(error)) throw error;
    Sentry.withScope((scope) => {
      scope.setTag("feature", "razorpay-webhook");
      scope.setTag("eventId", eventId);
      // Non-sensitive error message only: never attach payment payload, amounts, or customer info
      const sanitized = new Error(error instanceof Error ? error.message : "Razorpay webhook processing failed");
      Sentry.captureException(sanitized);
    });
    console.error("Razorpay webhook processing failed:", error)
    return NextResponse.json(
      { error: "Webhook handler failed" },
      { status: 500 },
    )
  }
}
