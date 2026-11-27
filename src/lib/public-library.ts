import type { Prisma } from '@prisma/client';

// The complete boundary for library data sent to students. Staff queries must
// explicitly select any additional fields after checking library permissions.
export const PUBLIC_PLAN_SELECT = {
  id: true, name: true, type: true, durationHours: true, validityDays: true,
  price: true, discount: true,
} as const satisfies Prisma.PlanSelect;

export const PUBLIC_SEAT_SELECT = {
  id: true, name: true, type: true, gridX: true, gridY: true,
  hasLocker: true, lockerPriceDaily: true, premiumPriceDaily: true,
  syncPremiumOffers: true,
} as const satisfies Prisma.SeatSelect;

export const PUBLIC_LOCKER_SELECT = {
  id: true, name: true, price: true,
} as const satisfies Prisma.StandaloneLockerSelect;

export const PUBLIC_LIBRARY_SELECT = {
  id: true, name: true, description: true, address: true,
  locality: true, city: true, district: true, state: true, pinCode: true,
  metroStation: true, metroDistance: true, googleMapsUrl: true,
  managerPhone: true, whatsapp: true, openingTime: true, closingTime: true,
  photos: true, facilities: true, seatsAvailable: true, compactSeatMap: true,
  seatNaming: true,
  plans: { where: { isActive: true }, select: PUBLIC_PLAN_SELECT },
  seats: { select: PUBLIC_SEAT_SELECT },
  standaloneLockers: { select: PUBLIC_LOCKER_SELECT },
} as const satisfies Prisma.LibrarySelect;

export type PublicLibrary = Prisma.LibraryGetPayload<{ select: typeof PUBLIC_LIBRARY_SELECT }>;

export const PUBLIC_LIBRARY_CARD_SELECT = {
  id: true, name: true, address: true, locality: true, city: true,
  metroStation: true, metroDistance: true, photos: true, facilities: true,
  openingTime: true, closingTime: true, seatsAvailable: true,
  plans: PUBLIC_LIBRARY_SELECT.plans,
} as const satisfies Prisma.LibrarySelect;

export type PublicLibraryCard = Prisma.LibraryGetPayload<{ select: typeof PUBLIC_LIBRARY_CARD_SELECT }>;

/** Project cache hits too: old cache entries must never bypass the boundary. */
function project(value: unknown, selection: Record<string, unknown>): unknown {
  if (Array.isArray(value)) return value.map(item => project(item, selection));
  if (!value || typeof value !== 'object') return value;
  const input = value as Record<string, unknown>;
  return Object.fromEntries(Object.entries(selection).filter(([key]) => Object.hasOwn(input, key))
    .map(([key, rule]) => [key, rule === true ? (Array.isArray(input[key])
      ? (input[key] as unknown[]).filter(item => typeof item === 'string')
      : input[key] !== null && typeof input[key] === 'object' ? null : input[key])
      : project(input[key], (rule as { select: Record<string, unknown> }).select)]));
}

export function publicLibrary(value: unknown): PublicLibrary {
  return project(value, PUBLIC_LIBRARY_SELECT) as PublicLibrary;
}
