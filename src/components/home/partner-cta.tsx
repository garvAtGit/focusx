"use client"

import { ArrowRight } from "lucide-react"
import Link from "next/link"

/**
 * One full-width section in solid brand blue (the single bold colour moment
 * on the home page), with very large type.
 */
export function PartnerCTA() {
  return (
    <section className="bg-primary text-primary-foreground">
      <div className="container max-w-[1300px] mx-auto px-6 md:px-10 py-20 md:py-28">
        <p className="text-[15px] font-medium text-white/80">For library owners</p>
        <h2 className="mt-4 max-w-4xl font-heading text-[44px] sm:text-[64px] md:text-[88px] font-semibold leading-[0.98] tracking-[-0.04em] text-white">
          Empty seats? Fill them today.
        </h2>
        <p className="mt-6 max-w-xl text-[18px] leading-relaxed text-white/85">
          List your library on FocusX, take bookings and payments online, and let students check in with their phone.
        </p>
        <div className="mt-10 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/login?intent=partner&amp;returnUrl=%2Fonboarding"
            className="inline-flex h-12 items-center justify-center gap-2 rounded-full bg-white px-7 text-[16px] font-semibold text-slate-900 hover:bg-white/90 transition-colors"
          >
            List your library
            <ArrowRight className="w-5 h-5" />
          </Link>
          <Link
            href="/contact"
            className="inline-flex h-12 items-center justify-center rounded-full border border-white/40 px-7 text-[16px] font-semibold text-white hover:bg-white/10 transition-colors"
          >
            Talk to us
          </Link>
        </div>
      </div>
    </section>
  )
}
