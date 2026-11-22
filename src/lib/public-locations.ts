import { unstable_cache } from 'next/cache';
import prisma from '@/lib/prisma';
import { publicSlug } from './public-seo';

export const publicLocations = unstable_cache(async () => prisma.library.findMany({
  where: { kycStatus: 'APPROVED', city: { not: null } },
  select: { city: true, locality: true, updatedAt: true },
  orderBy: { updatedAt: 'desc' }, distinct: ['city', 'locality'],
}), ['public-location-directory-v1'], { revalidate: 300 });

export async function resolvePublicLocation(city: string, locality?: string) {
  const locations = await publicLocations();
  return locations.find(location => location.city && publicSlug(location.city) === publicSlug(city)
    && (!locality || (location.locality && publicSlug(location.locality) === publicSlug(locality))));
}
