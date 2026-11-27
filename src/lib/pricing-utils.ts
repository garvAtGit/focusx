import { lockerChargePaise } from './locker-pricing';

export function calculateBookingTotal(booking: any) {
  if (!booking.plan) return 0;
  
  if (booking.bookingIntent?.expectedAmountPaise !== undefined) {
    return Math.round(booking.bookingIntent.expectedAmountPaise / 100);
  }
  
  const basePrice = booking.plan.discount 
    ? booking.plan.price - (booking.plan.price * booking.plan.discount / 100) 
    : booking.plan.price;
    
  // Fallback for old bookings without a quote: same rules as the server's
  // booking-engine/pricing-policy.ts (which is what students are charged).
  let lockerCost = 0;
  let premiumCost = 0;
  const isReserved = booking.plan.type === 'FIXED';

  if (booking.seat && isReserved) {
    if (booking.hasLocker && booking.seat.lockerPriceDaily) {
      lockerCost += booking.seat.lockerPriceDaily * booking.plan.validityDays;
    }
    if (booking.seat.type === 'PREMIUM' && booking.seat.premiumPriceDaily) {
      premiumCost = booking.seat.premiumPriceDaily * booking.plan.validityDays;
      if (booking.seat.syncPremiumOffers !== false && booking.plan.discount) {
        premiumCost -= (premiumCost * booking.plan.discount / 100);
      }
    }
  }
  if (booking.standaloneLocker) {
    // Standalone lockers are priced per 30-day month, in addition to any seat locker.
    lockerCost += lockerChargePaise(booking.standaloneLocker.price, booking.plan.validityDays) / 100;
  }

  return Math.round(basePrice + lockerCost + premiumCost);
}
