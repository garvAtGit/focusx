-- S1: store every time as timestamptz, S1 money in whole paise, S3 support deadlines.
-- Existing values are already UTC wall-clock times (verified 2026-11-22), so they are
-- converted with AT TIME ZONE 'UTC': the instant is unchanged, nothing is shifted.
-- The client_* views read these columns, so they are dropped and recreated unchanged.
SET LOCAL timezone = 'UTC';

DROP VIEW public."client_libraries", public."client_plans", public."client_seats", public."client_standalone_lockers", public."client_active_bookings", public."client_user_profiles", public."client_timeline_logs";

-- AlterTable
ALTER TABLE "Booking" ALTER COLUMN "startTime" SET DATA TYPE TIMESTAMPTZ(3) USING "startTime" AT TIME ZONE 'UTC',
ALTER COLUMN "endTime" SET DATA TYPE TIMESTAMPTZ(3) USING "endTime" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "pausedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "pausedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "resumedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "resumedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "BookingIntent" ALTER COLUMN "startsAt" SET DATA TYPE TIMESTAMPTZ(3) USING "startsAt" AT TIME ZONE 'UTC',
ALTER COLUMN "endsAt" SET DATA TYPE TIMESTAMPTZ(3) USING "endsAt" AT TIME ZONE 'UTC',
ALTER COLUMN "holdExpiresAt" SET DATA TYPE TIMESTAMPTZ(3) USING "holdExpiresAt" AT TIME ZONE 'UTC',
ALTER COLUMN "providerPaidAt" SET DATA TYPE TIMESTAMPTZ(3) USING "providerPaidAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "BookingPauseEvent" ALTER COLUMN "timestamp" SET DATA TYPE TIMESTAMPTZ(3) USING "timestamp" AT TIME ZONE 'UTC',
ALTER COLUMN "endTime" SET DATA TYPE TIMESTAMPTZ(3) USING "endTime" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "CanvasState" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "CheckinLog" ALTER COLUMN "timestamp" SET DATA TYPE TIMESTAMPTZ(3) USING "timestamp" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "DeviceDiagnosticLog" ALTER COLUMN "timestamp" SET DATA TYPE TIMESTAMPTZ(3) USING "timestamp" AT TIME ZONE 'UTC',
ALTER COLUMN "serverReceivedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "serverReceivedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "DeviceScreenHistory" ALTER COLUMN "timestamp" SET DATA TYPE TIMESTAMPTZ(3) USING "timestamp" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "EntryLog" ALTER COLUMN "timestamp" SET DATA TYPE TIMESTAMPTZ(3) USING "timestamp" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Expense" ADD COLUMN     "amountPaise" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "date" SET DATA TYPE TIMESTAMPTZ(3) USING "date" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "HardwareClaim" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Inquiry" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Library" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "LibraryActivityLog" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "LibraryRule" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "LibraryStaff" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Notification" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "readAt" SET DATA TYPE TIMESTAMPTZ(3) USING "readAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "NotificationBroadcast" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "scheduledFor" SET DATA TYPE TIMESTAMPTZ(3) USING "scheduledFor" AT TIME ZONE 'UTC',
ALTER COLUMN "claimedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "claimedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "OtaDeviceRollout" ALTER COLUMN "dispatchedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "dispatchedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "completedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "completedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "OtaRollout" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Plan" ADD COLUMN     "pricePaise" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "PlatformFeedback" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "ProcessedWebhookEvent" ALTER COLUMN "processedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "processedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "PushDeliveryQueue" ALTER COLUMN "nextAttemptAt" SET DATA TYPE TIMESTAMPTZ(3) USING "nextAttemptAt" AT TIME ZONE 'UTC',
ALTER COLUMN "claimedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "claimedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "PushSubscription" ALTER COLUMN "lastSuccessAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lastSuccessAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lastFailureAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lastFailureAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Query" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "RealtimeOutbox" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "nextAttemptAt" SET DATA TYPE TIMESTAMPTZ(3) USING "nextAttemptAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lockedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lockedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "RefundTask" ALTER COLUMN "nextAttemptAt" SET DATA TYPE TIMESTAMPTZ(3) USING "nextAttemptAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lockedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lockedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "completedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "completedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Relay" ALTER COLUMN "lastSync" SET DATA TYPE TIMESTAMPTZ(3) USING "lastSync" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lastSeenAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lastSeenAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lastScreenUpdatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lastScreenUpdatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "lastDiagAckAt" SET DATA TYPE TIMESTAMPTZ(3) USING "lastDiagAckAt" AT TIME ZONE 'UTC',
ALTER COLUMN "liveDebugUntil" SET DATA TYPE TIMESTAMPTZ(3) USING "liveDebugUntil" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "ResourceLease" ALTER COLUMN "expiresAt" SET DATA TYPE TIMESTAMPTZ(3) USING "expiresAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "RuleExecution" ALTER COLUMN "executedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "executedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "Seat" ADD COLUMN     "lockerPriceDailyPaise" INTEGER,
ADD COLUMN     "premiumPriceDailyPaise" INTEGER,
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "StaffAuditLog" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "StandaloneLocker" ADD COLUMN     "pricePaise" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "StudentInfoRequest" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "respondedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "respondedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "expiresAt" SET DATA TYPE TIMESTAMPTZ(3) USING "expiresAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "SupportTicket" ADD COLUMN     "firstRespondedAt" TIMESTAMPTZ(3),
ADD COLUMN     "firstResponseDueAt" TIMESTAMPTZ(3),
ADD COLUMN     "resolutionDueAt" TIMESTAMPTZ(3),
ADD COLUMN     "slaPausedAt" TIMESTAMPTZ(3),
ADD COLUMN     "slaPausedMinutes" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "resolvedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "resolvedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "closedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "closedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "escalatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "escalatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "botProcessedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "botProcessedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "TicketMessage" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "User" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC',
ALTER COLUMN "updatedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "updatedAt" AT TIME ZONE 'UTC',
ALTER COLUMN "dob" SET DATA TYPE TIMESTAMPTZ(3) USING "dob" AT TIME ZONE 'UTC',
ALTER COLUMN "kycAadhaarDob" SET DATA TYPE TIMESTAMPTZ(3) USING "kycAadhaarDob" AT TIME ZONE 'UTC',
ALTER COLUMN "lastActiveDate" SET DATA TYPE TIMESTAMPTZ(3) USING "lastActiveDate" AT TIME ZONE 'UTC',
ALTER COLUMN "kycVerifiedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "kycVerifiedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "UsernameChangeLog" ALTER COLUMN "changedAt" SET DATA TYPE TIMESTAMPTZ(3) USING "changedAt" AT TIME ZONE 'UTC';

-- AlterTable
ALTER TABLE "WinterArcEnrollment" ALTER COLUMN "createdAt" SET DATA TYPE TIMESTAMPTZ(3) USING "createdAt" AT TIME ZONE 'UTC';



-- Money: exact whole-paise copies of the rupee prices. Old app versions and screens keep
-- writing rupees; this trigger keeps both columns equal whichever side is written.
UPDATE "Plan" SET "pricePaise" = round(price::numeric * 100);
UPDATE "StandaloneLocker" SET "pricePaise" = round(price::numeric * 100);
UPDATE "Expense" SET "amountPaise" = round(amount::numeric * 100);
UPDATE "Seat" SET "lockerPriceDailyPaise" = round("lockerPriceDaily"::numeric * 100),
                  "premiumPriceDailyPaise" = round("premiumPriceDaily"::numeric * 100);

CREATE OR REPLACE FUNCTION public.focusx_sync_paise() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  r text := TG_ARGV[0];
  p text := TG_ARGV[1];
  n jsonb := to_jsonb(NEW);
  o jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF n->>r IS NOT NULL THEN
      n := jsonb_set(n, ARRAY[p], to_jsonb(round((n->>r)::numeric * 100)::int));
    ELSIF n->>p IS NOT NULL THEN
      n := jsonb_set(n, ARRAY[r], to_jsonb((n->>p)::numeric / 100));
    END IF;
  ELSIF (n->r) IS DISTINCT FROM (o->r) THEN
    n := jsonb_set(n, ARRAY[p], CASE WHEN n->>r IS NULL THEN 'null'::jsonb ELSE to_jsonb(round((n->>r)::numeric * 100)::int) END);
  ELSIF (n->p) IS DISTINCT FROM (o->p) THEN
    n := jsonb_set(n, ARRAY[r], CASE WHEN n->>p IS NULL THEN 'null'::jsonb ELSE to_jsonb((n->>p)::numeric / 100) END);
  END IF;
  RETURN jsonb_populate_record(NEW, n);
END $$;

CREATE TRIGGER focusx_sync_price_paise BEFORE INSERT OR UPDATE ON "Plan" FOR EACH ROW EXECUTE FUNCTION public.focusx_sync_paise('price', 'pricePaise');
CREATE TRIGGER focusx_sync_price_paise BEFORE INSERT OR UPDATE ON "StandaloneLocker" FOR EACH ROW EXECUTE FUNCTION public.focusx_sync_paise('price', 'pricePaise');
CREATE TRIGGER focusx_sync_amount_paise BEFORE INSERT OR UPDATE ON "Expense" FOR EACH ROW EXECUTE FUNCTION public.focusx_sync_paise('amount', 'amountPaise');
CREATE TRIGGER focusx_sync_locker_paise BEFORE INSERT OR UPDATE ON "Seat" FOR EACH ROW EXECUTE FUNCTION public.focusx_sync_paise('lockerPriceDaily', 'lockerPriceDailyPaise');
CREATE TRIGGER focusx_sync_premium_paise BEFORE INSERT OR UPDATE ON "Seat" FOR EACH ROW EXECUTE FUNCTION public.focusx_sync_paise('premiumPriceDaily', 'premiumPriceDailyPaise');

CREATE VIEW public."client_libraries" AS
 SELECT id,
    name,
    address,
    locality,
    city,
    photos,
    facilities,
    "closingTime",
    description,
    district,
    "openingTime",
    "pinCode",
    "seatsAvailable",
    state,
    whatsapp,
    "managerPhone",
    "googleMapsUrl",
    "compactSeatMap",
    "seatNaming"
   FROM "Library"
  WHERE "kycStatus" = 'APPROVED'::"KycStatus";

CREATE VIEW public."client_plans" AS
 SELECT p.id,
    p."libraryId",
    p.name,
    p.type,
    p."durationHours",
    p."validityDays",
    p.price,
    p.discount
   FROM "Plan" p
     JOIN "Library" l ON p."libraryId" = l.id
  WHERE p."isActive" = true AND l."kycStatus" = 'APPROVED'::"KycStatus";

CREATE VIEW public."client_seats" AS
 SELECT s.id,
    s."libraryId",
    s.name,
    s.type,
    s."hasLocker",
    s."gridX",
    s."gridY"
   FROM "Seat" s
     JOIN "Library" l ON s."libraryId" = l.id
  WHERE l."kycStatus" = 'APPROVED'::"KycStatus";

CREATE VIEW public."client_standalone_lockers" AS
 SELECT sl.id,
    sl."libraryId",
    sl.name,
    sl.price
   FROM "StandaloneLocker" sl
     JOIN "Library" l ON sl."libraryId" = l.id
  WHERE l."kycStatus" = 'APPROVED'::"KycStatus";

CREATE VIEW public."client_active_bookings" AS
 SELECT id,
    "studentId",
    "libraryId",
    "seatId",
    "planId",
    "startTime",
    "endTime",
    status,
    "createdAt",
    "updatedAt",
    "hasLocker",
    "standaloneLockerId",
    "isPaused",
    "pausedAt",
    ( SELECT json_build_object('id', l.id, 'name', l.name, 'address', l.address, 'city', l.city, 'locality', l.locality) AS json_build_object
           FROM "Library" l
          WHERE l.id = b."libraryId") AS library,
    ( SELECT json_build_object('id', p.id, 'name', p.name, 'price', p.price, 'validityDays', p."validityDays") AS json_build_object
           FROM "Plan" p
          WHERE p.id = b."planId") AS plan,
        CASE
            WHEN "seatId" IS NOT NULL THEN ( SELECT json_build_object('id', s.id, 'name', s.name, 'type', s.type) AS json_build_object
               FROM "Seat" s
              WHERE s.id = b."seatId")
            ELSE NULL::json
        END AS seat,
        CASE
            WHEN "standaloneLockerId" IS NOT NULL THEN ( SELECT json_build_object('id', sl.id, 'name', sl.name) AS json_build_object
               FROM "StandaloneLocker" sl
              WHERE sl.id = b."standaloneLockerId")
            ELSE NULL::json
        END AS "standaloneLocker"
   FROM "Booking" b
  WHERE "endTime" > now() AND status <> 'CANCELLED'::"BookingStatus" AND (EXISTS ( SELECT 1
           FROM "User" u
          WHERE u.id = b."studentId" AND u."authId" = firebase_uid()));

CREATE VIEW public."client_user_profiles" AS
 SELECT id,
    name,
    email,
    "profilePhotoUrl",
    role,
    "uniqueId"
   FROM "User"
  WHERE "authId" = firebase_uid();

CREATE VIEW public."client_timeline_logs" AS
 SELECT cl.id,
    cl.status,
    cl."timestamp",
    l.name AS "libraryName"
   FROM "CheckinLog" cl
     LEFT JOIN "Library" l ON cl."libraryId" = l.id
  WHERE (EXISTS ( SELECT 1
           FROM "User" u
          WHERE u.id = cl."studentId" AND u."authId" = firebase_uid()));

GRANT INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_active_bookings" TO "anon";
GRANT INSERT, TRIGGER, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public."client_active_bookings" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_active_bookings" TO "service_role";
GRANT TRIGGER, INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public."client_libraries" TO "anon";
GRANT INSERT, TRIGGER, REFERENCES, TRUNCATE, DELETE, UPDATE, SELECT ON public."client_libraries" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_libraries" TO "service_role";
GRANT DELETE, INSERT, SELECT, UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public."client_plans" TO "anon";
GRANT INSERT, SELECT, REFERENCES, TRIGGER, TRUNCATE, DELETE, UPDATE ON public."client_plans" TO "authenticated";
GRANT INSERT, SELECT, TRIGGER, REFERENCES, TRUNCATE, DELETE, UPDATE ON public."client_plans" TO "service_role";
GRANT TRIGGER, INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public."client_seats" TO "anon";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_seats" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_seats" TO "service_role";
GRANT TRIGGER, INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public."client_standalone_lockers" TO "anon";
GRANT INSERT, TRIGGER, REFERENCES, TRUNCATE, DELETE, UPDATE, SELECT ON public."client_standalone_lockers" TO "authenticated";
GRANT INSERT, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_standalone_lockers" TO "service_role";
GRANT INSERT, TRIGGER, REFERENCES, TRUNCATE, DELETE, UPDATE ON public."client_timeline_logs" TO "anon";
GRANT SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_timeline_logs" TO "authenticated";
GRANT DELETE, INSERT, SELECT, UPDATE, TRUNCATE, REFERENCES, TRIGGER ON public."client_timeline_logs" TO "service_role";
GRANT INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public."client_user_profiles" TO "anon";
GRANT INSERT, TRIGGER, SELECT, UPDATE, DELETE, TRUNCATE, REFERENCES ON public."client_user_profiles" TO "authenticated";
GRANT INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, SELECT ON public."client_user_profiles" TO "service_role";

NOTIFY pgrst, 'reload schema';
