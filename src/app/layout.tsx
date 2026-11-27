import type { Metadata } from "next";
import { Inter, Inter_Tight } from "next/font/google";
import { Toaster } from "react-hot-toast";
import NextTopLoader from 'nextjs-toploader';
import { WebVitals } from "@/components/web-vitals";
import { MotionProvider } from "@/components/providers/MotionProvider";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import Script from "next/script";
import "./globals.css";

// Type system: Inter for reading, Inter Tight for headings.
const textFont = Inter({
  variable: "--font-sans",
  subsets: ["latin"],
  display: "swap",
});

const headingFont = Inter_Tight({
  variable: "--font-heading",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || 'https://www.focusx.in'),
  title: {
    template: "%s | FocusX",
    default: "FocusX | Book Premium Study Libraries Near You",
  },
  description: "Find and book premium study libraries starting at ₹500/mo. Compare seats, amenities & ratings on FocusX — India's study space platform.",
  openGraph: {
    title: "FocusX | Book Premium Study Libraries",
    description: "Find study libraries, compare their listed plans and amenities, and book a seat on FocusX.",
    url: "https://www.focusx.in",
    siteName: "FocusX",
    images: [
      {
        url: "/final-logo.svg",
        width: 1200,
        height: 630,
        alt: "FocusX - Book Study Libraries",
      },
    ],
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "FocusX | Book Premium Study Libraries",
    description: "Find study libraries, compare their listed plans and amenities, and book a seat on FocusX.",
    images: ["/final-logo.svg"],
  },
  icons: {
    icon: "/final-logo.svg",
  },
  manifest: "/manifest.json",
};

import { Suspense } from "react";
import { SessionRestorerWrapper } from "@/components/SessionRestorerWrapper";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${textFont.variable} ${headingFont.variable} h-full antialiased`}
    >
      <head>
        <link rel="preconnect" href="https://focusdesk-95385.firebaseapp.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://apis.google.com" crossOrigin="anonymous" />
      </head>
      <body className="min-h-full flex flex-col font-sans bg-background text-foreground">
        <NextTopLoader color="hsl(var(--primary))" showSpinner={false} />
        <a href="#main-content" className="skip-link">Skip to content</a>
        <WebVitals />
        <Suspense fallback={null}>
          <SessionRestorerWrapper />
        </Suspense>
        <MotionProvider>
          <ConfirmProvider>
            {children}
          </ConfirmProvider>
        </MotionProvider>
        <Toaster
          position="bottom-center"
          toastOptions={{
            style: { borderRadius: "8px", fontSize: "14px", padding: "10px 14px" },
          }}
        />
        <Script id="register-sw" strategy="afterInteractive">
          {`
            if ('serviceWorker' in navigator) {
              window.addEventListener('load', function() {
                navigator.serviceWorker.register('/sw.js').then(
                  function (registration) {
                    console.log('Service Worker registration successful with scope: ', registration.scope);
                  },
                  function (err) {
                    console.log('Service Worker registration failed: ', err);
                  }
                );
              });
            }
          `}
        </Script>
      </body>
    </html>
  );
}
