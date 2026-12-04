import type { BookingIntent } from '@prisma/client'
import { getRazorpayClient } from './razorpay'
import { cancelBookingIntentByReference, confirmOnlinePayment } from './booking-authority'
import { invalidateLibraryRuntimeCache } from './library-cache'

/**
 * Website checkouts are only re-checked with Razorpay for two days. Older
 * cases are left alone so opening an old page never confirms or refunds them.
 */
export function isRecentCheckout(createdAt: Date): boolean {
  return Date.now() - createdAt.getTime() < 2 * 24 * 60 * 60 * 1000
}

/** Recover lost callbacks/webhooks using provider facts, never client payment assumptions. */
export async function reconcileMobilePayment(intent: Pick<BookingIntent, 'referenceId' | 'providerOrderId' | 'status' | 'holdExpiresAt' | 'expectedAmountPaise' | 'currency'> & { providerLinkId?: string | null }) {
  if (intent.status === 'CONFIRMED' || intent.status === 'REFUNDED' || intent.status === 'REFUND_PENDING') return
  if (!intent.providerOrderId && intent.providerLinkId) {
    // Website checkouts use payment links. Ask Razorpay whether the link was paid.
    const settled = await reconcilePaymentLink({ ...intent, providerLinkId: intent.providerLinkId })
    if (settled) return
  }
  if (intent.providerOrderId) {
    const payments = await getRazorpayClient().orders.fetchPayments(intent.providerOrderId)
    const paid = payments.items.find(payment => payment.status === 'captured' && payment.captured)
    if (paid) {
      if (paid.order_id !== intent.providerOrderId || Number(paid.amount) !== intent.expectedAmountPaise || paid.currency !== intent.currency) throw new Error('Provider payment does not match this checkout')
      const result = await confirmOnlinePayment({ referenceId: intent.referenceId, providerOrderId: intent.providerOrderId, paymentId: paid.id, paidAmountPaise: Number(paid.amount), currency: paid.currency, paidAt: new Date(paid.created_at * 1000) })
      if (result.status === 'CONFIRMED') await invalidateLibraryRuntimeCache(result.booking.libraryId)
      return
    }
    // Authorization can still be captured. Do not expire it while the provider is settling.
    if (payments.items.some(payment => payment.status === 'authorized')) return
  }
  if (intent.holdExpiresAt && intent.holdExpiresAt <= new Date()) {
    await cancelBookingIntentByReference(intent.referenceId, 'PAYMENT_HOLD_EXPIRED', 'EXPIRED')
  }
}

/**
 * Confirm a website (payment link) checkout from Razorpay's own records.
 * Returns true when the payment was found or is still settling, so the caller
 * must not expire the checkout.
 */
async function reconcilePaymentLink(intent: { referenceId: string; providerLinkId: string; expectedAmountPaise: number; currency: string }): Promise<boolean> {
  const razorpay = getRazorpayClient()
  const link = await razorpay.paymentLink.fetch(intent.providerLinkId) as unknown as {
    status?: string
    payments?: Array<{ payment_id?: string; status?: string }> | null
  }
  const linkPayments = link.payments ?? []
  const capturedRef = linkPayments.find(payment => payment.status === 'captured' && payment.payment_id)
  if (!capturedRef?.payment_id) {
    return linkPayments.some(payment => payment.status === 'authorized')
  }
  const paid = await razorpay.payments.fetch(capturedRef.payment_id)
  if (paid.status !== 'captured' || Number(paid.amount) !== intent.expectedAmountPaise || paid.currency !== intent.currency) {
    throw new Error('Provider payment does not match this checkout')
  }
  const result = await confirmOnlinePayment({
    referenceId: intent.referenceId,
    providerLinkId: intent.providerLinkId,
    paymentId: paid.id,
    paidAmountPaise: Number(paid.amount),
    currency: paid.currency,
    paidAt: new Date(Number(paid.created_at) * 1000),
  })
  if (result.status === 'CONFIRMED') await invalidateLibraryRuntimeCache(result.booking.libraryId)
  return true
}
