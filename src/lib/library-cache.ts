import { redis } from "@/lib/redis"
import prisma from "@/lib/prisma"
import { invalidateStudentsCache } from "@/lib/student-cache"
import { PUBLIC_LIBRARY_SELECT, publicLibrary, type PublicLibrary } from "@/lib/public-library"

export type CachedLibraryDetails = PublicLibrary

export function activeBookingsCacheKey(libraryId: string): string {
  return `library:${libraryId}:active_bookings`
}

export function libraryDetailsCacheKey(libraryId: string): string {
  return `library:public:v2:${libraryId}`
}

/** Mobile app: the whole approved catalogue (one key, small). */
export const MOBILE_CATALOGUE_CACHE_KEY = "mobile:libraries:v2"

/** Mobile app: one library's public detail. */
export function mobileLibraryDetailCacheKey(libraryId: string): string {
  return `mobile:library:v2:${libraryId}`
}

export function librarySeatLayoutCacheKey(libraryId: string): string {
  return `library:${libraryId}:seat_layout`
}

export async function invalidateLibraryRuntimeCache(libraryId: string): Promise<void> {
  try {
    await redis.del(
      libraryDetailsCacheKey(libraryId),
      librarySeatLayoutCacheKey(libraryId),
      activeBookingsCacheKey(libraryId),
      `library:${libraryId}:active_leases`,
      `library_students:${libraryId}`,
      mobileLibraryDetailCacheKey(libraryId),
      MOBILE_CATALOGUE_CACHE_KEY,
    )
    await invalidateStudentsCache(libraryId)
  } catch (error) {
    console.warn("Library runtime cache invalidation failed:", error)
  }
}

export async function getCachedLibraryDetails(
  id: string,
): Promise<CachedLibraryDetails | null> {
  const cacheKey = libraryDetailsCacheKey(id)
  try {
    const cached = await redis.get(cacheKey)
    if (cached) {
      return publicLibrary(typeof cached === "string" ? JSON.parse(cached) : cached)
    }
  } catch (error) {
    console.warn("Redis get cached library failed, reading from DB:", error)
  }

  const library = await prisma.library.findUnique({
    where: { id, kycStatus: 'APPROVED' },
    select: PUBLIC_LIBRARY_SELECT,
  })

  if (library) {
    try {
      await redis.set(cacheKey, library, { ex: 3600 }) // 1 hour TTL
    } catch (error) {
      console.warn("Redis set cached library failed:", error)
    }
  }

  return library
}
