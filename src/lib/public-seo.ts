import type { PublicLibrary } from './public-library';

export const FOCUSX_URL = 'https://www.focusx.in';

export function publicSlug(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
    .replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
}

export function localityPath(city: string, locality?: string | null): string {
  return `/${publicSlug(city)}/libraries${locality ? `/${publicSlug(locality)}` : ''}`;
}

export function jsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

export function libraryStructuredData(library: PublicLibrary) {
  const prices = library.plans.map(plan => plan.price).filter(price => Number.isFinite(price) && price >= 0);
  return {
    '@context': 'https://schema.org', '@type': ['LocalBusiness', 'Library'],
    name: library.name, url: `${FOCUSX_URL}/library/${encodeURIComponent(library.id)}`,
    ...(library.photos.length ? { image: library.photos } : {}),
    address: {
      '@type': 'PostalAddress', streetAddress: library.address,
      ...(library.locality || library.city ? { addressLocality: library.locality || library.city } : {}),
      ...(library.state ? { addressRegion: library.state } : {}),
      ...(library.pinCode ? { postalCode: library.pinCode } : {}),
    },
    ...(prices.length ? { priceRange: `₹${Math.min(...prices)} – ₹${Math.max(...prices)}` } : {}),
    ...(library.managerPhone ? { telephone: library.managerPhone } : {}),
    // There is no verified day-of-week schedule in the current model. Do not
    // infer seven-day opening hours from two time-of-day fields.
  };
}
