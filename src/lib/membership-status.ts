/**
 * One definition of what a booking row means for a student's membership,
 * shared by the Students tab (server and client), the profile panel and the
 * booking rules. Safe to import from client components: no database access.
 */

/**
 * Reasons the system or the student gave when a booking request ended
 * without payment. These never mean the library revoked anyone.
 */
export const UNPAID_REQUEST_REASONS = [
  "PAYMENT_HOLD_EXPIRED",
  "PAYMENT_LINK_EXPIRED",
  "PAYMENT_LINK_CANCELLED",
  "RECEPTION_PAYMENT_REJECTED",
  "USER_CANCELLED",
  "ABANDONED_CHECKOUT",
  "SUPERSEDED_BY_NEW_BOOKING",
  "SUPERSEDED_BY_DESK",
] as const

const UNPAID_REQUEST_REASON_SET: ReadonlySet<string> = new Set(UNPAID_REQUEST_REASONS)

type MembershipRow = { status: string; revokedReason?: string | null }

/** A cancelled booking that staff (or an automation) ended on purpose. */
export function isStaffRevocation(booking: MembershipRow): boolean {
  return (
    booking.status === "CANCELLED"
    && Boolean(booking.revokedReason)
    && !UNPAID_REQUEST_REASON_SET.has(booking.revokedReason ?? "")
  )
}

/**
 * A request that never became a membership: still waiting for payment, or
 * cancelled because nobody paid. It must not change which tab a student is in.
 */
export function isUnpaidRequest(booking: MembershipRow): boolean {
  return booking.status === "PENDING_PAYMENT"
    || (booking.status === "CANCELLED" && !isStaffRevocation(booking))
}
