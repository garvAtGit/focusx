import { libraryStructuredData, jsonLd } from '@/lib/public-seo';
import { notFound } from "next/navigation"
import type { Metadata } from "next"
import { cache } from "react"
import { LibraryClient } from "./LibraryClient"
import { getCachedLibraryDetails } from "@/lib/library-cache"

// Cached library data. Shared across generateMetadata and page render in a single request (React cache),
// and shared across all students in Redis for 1 hour. Automatically busted by invalidateLibraryRuntimeCache.
const getCachedLibrary = cache(async (id: string) => {
  return await getCachedLibraryDetails(id)
})

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://www.focusx.in';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>
}): Promise<Metadata> {
  const { id } = await params;
  if (!id) return {};

  const library = await getCachedLibrary(id);
  if (!library) {
    return { title: "Library not found" };
  }

  const area = library.locality || library.city || "your area";
  const monthlyPlans = library.plans.filter((plan) => plan.validityDays >= 28);
  const plansToUse = monthlyPlans.length > 0 ? monthlyPlans : library.plans;
  const minPrice = plansToUse.length > 0
    ? Math.min(...plansToUse.map((plan) => plan.price))
    : null;
  const title = `${library.name} — Study Library in ${area}`;
  const description = `Book a seat at ${library.name}, a premium study library in ${area}${library.city ? `, ${library.city}` : ''}. ${minPrice === null ? 'See current plans and amenities.' : `Listed plans from ₹${minPrice}.`} Reserve on FocusX.`;
  const canonical = `${APP_URL}/library/${id}`;
  const image = library.photos.length > 0 ? library.photos[0] : "/final-logo.svg";

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      title,
      description,
      url: canonical,
      images: [{ url: image, width: 1200, height: 630, alt: `${library.name} study library` }],
      type: "website",
    },
    twitter: { card: "summary_large_image", title, description, images: [image] },
  };
}

export default async function LibraryDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params;

  if (!id) {
    return notFound()
  }

  // Heavy static data fetch explicitly cached for the static shell
  const library = await getCachedLibrary(id);

  if (!library) {
    return notFound()
  }

  const schema = libraryStructuredData(library);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(schema) }}
      />
      <LibraryClient 
        library={library} 
        // Initial props are empty, client-side effect will fetch dynamic data
        occupiedSeatIds={[]} 
        occupiedLockerIds={[]} 
        studentId={""} 
        currentPlanEndDate={null} 
        studentPhone={""}
        studentEmail={""}
      />
    </>
  )
}
