import Link from "next/link";
import { ReactNode } from "react";
import Image from "next/image";
import { ScrollDirection } from "@/components/scroll-direction";
import { Footer } from "@/components/footer";
import { EmbedStyles } from "@/components/EmbedStyles";

import { Suspense } from "react";
import { NavbarAuth } from "@/components/navbar-auth";

export default async function StudentLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col min-h-screen bg-background">
      <Suspense fallback={null}>
        <EmbedStyles />
      </Suspense>
      <ScrollDirection />
      {/* Top Navbar */}
      <header className="navbar-sticky sticky top-0 z-50 w-full border-b border-border bg-white transition-transform duration-300 ease-in-out">
        <div className="container mx-auto flex h-16 items-center justify-between px-4 md:h-20 md:px-10">
          <Link href="/?explore=true" aria-label="FocusX home" className="flex items-center gap-2 group">
            <Image src="/final-logo.svg" alt="" width={40} height={40} className="object-contain md:w-12 md:h-12" />
            <span className="text-primary font-heading font-semibold tracking-tight text-[20px] md:text-[22px]">FocusX</span>
          </Link>

          <div className="flex items-center gap-2 md:gap-4">

            
            <Suspense fallback={<div className="w-8 h-8 rounded-full bg-gray-200 animate-pulse ml-2" />}>
              <NavbarAuth />
            </Suspense>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main id="main-content" tabIndex={-1} className="flex-1 w-full bg-background flex flex-col outline-none">
        {children}
      </main>

      <Footer />
    </div>
  );
}
