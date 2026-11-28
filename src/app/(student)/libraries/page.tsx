import { PUBLIC_LIBRARY_CARD_SELECT, publicLibrary, type PublicLibraryCard } from '@/lib/public-library';
import prisma from "@/lib/prisma"
import Link from "next/link"
import { MapPin } from "lucide-react"
import { HomeSearchShell } from "@/components/home-search-shell"
import Image from "next/image"
import { SaveButton } from "@/components/save-button"
import type { Prisma } from "@prisma/client"

import { redis } from "@/lib/redis"


import { Suspense } from "react";
import { formatHours, startingPrice } from "@/lib/format";

type LibraryWithPlans = PublicLibraryCard;

type LibrariesPageProps = {
  searchParams: Promise<{
    query?: string;
    lat?: string;
    lng?: string;
  }>;
};

export const metadata = {
  title: 'Find study libraries',
  description: 'Compare listed study libraries, current plans, photos and amenities on FocusX.',
  alternates: { canonical: 'https://www.focusx.in/libraries' },
};

export default async function LibrariesPage({ searchParams }: LibrariesPageProps) {
  // Consumer surface is role-agnostic: any visitor (including librarians/admins
  // who want to browse/book like a regular user) can view this page.
  const resolvedSearchParams = await searchParams;
  const query = resolvedSearchParams.query || "";
  const isNearMe = !!resolvedSearchParams.lat && !!resolvedSearchParams.lng;

  // We construct a cache key based on the search query.
  // If `isNearMe` is active, we bypass cache because location sorting is highly dynamic per user.
  const cacheKey = `libraries:public:v2:search:${query}`;
  let libraries: LibraryWithPlans[] | string | null = null;

  if (!isNearMe) {
    try {
      libraries = await redis.get<LibraryWithPlans[] | string>(cacheKey);
    } catch (e) {
      console.error("Redis get error:", e);
    }
  }

  if (!libraries) {
    libraries = await prisma.library.findMany({
      where: {
        kycStatus: "APPROVED",
        ...(query ? {
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { locality: { contains: query, mode: 'insensitive' } },
            { metroStation: { contains: query, mode: 'insensitive' } },
            { city: { contains: query, mode: 'insensitive' } }
          ]
        } : {})
      },
      select: PUBLIC_LIBRARY_CARD_SELECT,
      take: 60,
      orderBy: { createdAt: 'desc' }
    });

    if (!isNearMe && libraries) {
      try {
        await redis.set(cacheKey, JSON.stringify(libraries), { ex: 60 * 60 });
      } catch (e) {
        console.error("Redis set error:", e);
      }
    }
  } else if (typeof libraries === 'string') {
    try {
      const parsed: unknown = JSON.parse(libraries);
      libraries = Array.isArray(parsed) ? parsed as LibraryWithPlans[] : [];
    } catch {
      libraries = [];
    }
  }

  const visibleLibraries = Array.isArray(libraries) ? libraries.map(publicLibrary) : [];

  // Sort by distance if Near Me is active
  visibleLibraries.sort((a, b) => {
    if (isNearMe) {
      const distA = a.metroDistance || 999;
      const distB = b.metroDistance || 999;
      return distA - distB;
    }
    return 0;
  });

  return (
    <div className="flex flex-col min-h-screen">
      <Suspense fallback={<div className="h-20" />}>
        <HomeSearchShell />
      </Suspense>

      {/* Main Grid */}
      <section className="container mx-auto px-6 md:px-10 py-10 pb-20">
        <div className="flex items-center justify-between mb-8">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground font-heading">
            {query
              ? `Results for "${query}"`
              : `${visibleLibraries.length > 0 ? visibleLibraries.length : "0"} study libraries`}
          </h1>
          {query && (
            <Link href="/" className="text-sm text-primary font-medium hover:underline">
              Clear all
            </Link>
          )}
        </div>

        {visibleLibraries.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-20 text-muted-foreground">
            <MapPin className="h-10 w-10 mb-3 opacity-30" />
            <p className="text-lg font-medium">No libraries found</p>
            <p className="text-sm mt-1">Try a different query</p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
            {visibleLibraries.map((library, index) => {
              const monthlyPlans = library.plans.filter((plan) => plan.validityDays >= 28);
              const plansToUse = monthlyPlans.length > 0 ? monthlyPlans : library.plans;
              const minPrice = plansToUse.length > 0 
                ? Math.min(...plansToUse.map((plan) => plan.price))
                : 0;

              const locality = library.locality || library.address.split(',')[0];

              // Use uploaded photo if available, otherwise fallback
              let imageUrl = library.photos && library.photos.length > 0 ? library.photos[0] : null;
              if (!imageUrl) {
                imageUrl = "/final-logo.svg";
              }

              return (
                <Link key={library.id} href={`/library/${library.id}`} className="group flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-[border-color,box-shadow] duration-200 hover:border-foreground/20 hover:shadow-md cursor-pointer rise-in" style={{ ["--rise-delay" as string]: `${Math.min(index, 10) * 40}ms` }}>
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-muted">
                    <Image
                      src={imageUrl}
                      alt={`${library.name} study room in ${locality}, ${library.city || "Delhi"} — quiet seating with AC`}
                      fill
                      priority={index < 4}
                      sizes="(max-width: 768px) 100vw, (max-width: 1280px) 33vw, 20vw"
                      className="object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                    
                    <SaveButton 
                      library={{
                        id: library.id,
                        name: library.name,
                        locality: locality,
                        city: library.city,
                        metroStation: library.metroStation,
                        metroDistance: library.metroDistance,
                        minPrice: minPrice,
                        imageUrl: imageUrl || ""
                      }} 
                    />

                    <div className="absolute top-3 left-3 bg-white/95 px-2 py-0.5 rounded-md text-xs font-semibold border border-black/5 shadow-sm z-10 text-black">
                      Verified
                    </div>
                  </div>

                  {/* Info */}
                  <div className="flex flex-col gap-0.5 p-4">
                    <h3 className="font-semibold text-[17px] truncate text-foreground leading-snug tracking-tight">
                      {library.name}
                    </h3>
                    <p className="text-[13px] text-muted-foreground truncate">{locality}</p>
                    
                    {library.metroStation ? (
                      <p className="text-[13px] text-muted-foreground truncate">
                        {library.metroDistance ? `${library.metroDistance} km from ${library.metroStation} metro` : `Near ${library.metroStation} metro`}
                      </p>
                    ) : (
                      <p className="text-[13px] text-muted-foreground truncate">
                        {library.city}
                      </p>
                    )}
                    {formatHours(library.openingTime, library.closingTime) && (
                      <p className="text-[13px] text-muted-foreground truncate">
                        Open {formatHours(library.openingTime, library.closingTime)}
                      </p>
                    )}
                    {(() => {
                      const from = startingPrice(library.plans);
                      return from ? (
                        <p className="mt-3 text-foreground tabular-nums">
                          <span className="text-[13px] text-muted-foreground">From </span>
                          <span className="font-heading text-[24px] font-semibold tracking-[-0.02em]">₹{from.amount.toLocaleString("en-IN")}</span>
                          <span className="text-[14px] text-muted-foreground"> / {from.unit}</span>
                        </p>
                      ) : null;
                    })()}
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
