import type { Metadata } from "next"

export const metadata: Metadata = { title: "Locker payment | FocusX", robots: { index: false } }

/**
 * Where Razorpay sends a student who paid for a locker from the app. Public, because the
 * app's browser has no website login. Says nothing the payment webhook hasn't decided: the
 * app itself shows whether the locker is theirs.
 */
export default async function LockerPaidPage({ searchParams }: { searchParams: Promise<{ b?: string; razorpay_payment_link_status?: string }> }) {
  const { b, razorpay_payment_link_status: status } = await searchParams
  const booking = typeof b === "string" && /^[\w-]{1,64}$/.test(b) ? b : null
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 px-5 text-center">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">{status === "paid" ? "Payment done" : "Locker payment"}</h1>
        <p className="mt-2 text-base text-muted-foreground">Go back to the FocusX app to see your locker.</p>
      </div>
      <a href={booking ? `focusx://add-locker?bookingId=${booking}` : "focusx://bookings"} className="flex h-12 w-full items-center justify-center rounded-xl bg-primary px-6 text-base font-medium text-primary-foreground">
        Open FocusX app
      </a>
    </main>
  )
}
