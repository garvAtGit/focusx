-- Which site sent a booking (for now only "librarynear"). Additive: nothing else changes.
CREATE TABLE "BookingReferral" (
    "bookingIntentId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BookingReferral_pkey" PRIMARY KEY ("bookingIntentId")
);

CREATE INDEX "BookingReferral_source_createdAt_idx" ON "BookingReferral"("source", "createdAt");

-- Server-only table: no Supabase API access.
ALTER TABLE "BookingReferral" ENABLE ROW LEVEL SECURITY;
