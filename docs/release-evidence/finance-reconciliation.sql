-- Read-only independent reconciliation. Supply psql variables library_id,
-- from_date (inclusive) and until_date (exclusive), e.g. a calendar month.
-- This was not executed on production. Do not interpret missing legacy data
-- as zero collected or infer collections from current Plan.price.
BEGIN TRANSACTION READ ONLY;
WITH cohort AS (
  SELECT b.*, i."expectedAmountPaise"
  FROM "Booking" b LEFT JOIN "BookingIntent" i ON i."bookingId" = b.id
  WHERE b."libraryId" = :'library_id'
    AND b."createdAt" >= :'from_date'::timestamp
    AND b."createdAt" < :'until_date'::timestamp
    AND b.status IN ('CONFIRMED','COMPLETED','CANCELLED')
), collected AS (
  SELECT
    COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN COALESCE("expectedAmountPaise",
      COALESCE("amountPaidCashPaise",0)::bigint + COALESCE("amountPaidOnlinePaise",0) + COALESCE("amountDuePaise",0)) ELSE 0 END),0)::bigint AS booked_paise,
    COALESCE(SUM("amountPaidCashPaise"),0)::bigint AS cash_paise,
    COALESCE(SUM("amountPaidOnlinePaise"),0)::bigint AS online_paise,
    COALESCE(SUM(CASE WHEN status <> 'CANCELLED' THEN "amountDuePaise" ELSE 0 END),0)::bigint AS owed_paise,
    COUNT(*) FILTER (WHERE "amountPaidCashPaise" IS NULL AND "amountPaidOnlinePaise" IS NULL AND "amountDuePaise" IS NULL) AS unknown_bookings
  FROM cohort
), refunds AS (
  SELECT COALESCE(SUM(r."amountPaise"),0)::bigint AS paise
  FROM "RefundTask" r LEFT JOIN "BookingIntent" i ON i.id=r."intentId"
  WHERE r.status='COMPLETED'
    AND (r."bookingId" IN (SELECT id FROM cohort) OR i."bookingId" IN (SELECT id FROM cohort))
), expenses AS (
  SELECT COALESCE(SUM(ROUND(amount::numeric * 100)),0)::bigint AS paise
  FROM "Expense" WHERE "libraryId"=:'library_id'
    AND date >= :'from_date'::timestamp AND date < :'until_date'::timestamp
)
SELECT c.*, r.paise AS refunds_paise, e.paise AS expenses_paise,
  CASE WHEN c.unknown_bookings=0 THEN c.cash_paise+c.online_paise-r.paise-e.paise END AS profit_paise
FROM collected c CROSS JOIN refunds r CROSS JOIN expenses e;
ROLLBACK;
