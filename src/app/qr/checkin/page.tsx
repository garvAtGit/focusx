import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Check in - FocusX",
  robots: { index: false, follow: false },
};

const PLAY_URL = "https://play.google.com/store/apps/details?id=in.focusx.www.twa";

/**
 * Opened when a library's printed check-in QR is scanned with the phone's own camera
 * instead of the FocusX app. Hands the scan to the website (/student/scan, which asks for a
 * sign-in if needed) or to the app; nothing is recorded on this page.
 */
export default async function PrintedQrLanding({ searchParams }: { searchParams: Promise<{ r?: string; s?: string }> }) {
  const { r, s } = await searchParams;
  const valid = typeof r === "string" && /^desk:[A-Za-z0-9_-]{1,60}$/.test(r) && typeof s === "string" && /^[A-Za-z0-9_-]{24}$/.test(s);
  const webLink = valid ? `/student/scan?r=${encodeURIComponent(r!)}&s=${s}` : null;
  const appLink = valid ? `focusx://checkin?r=${encodeURIComponent(r!)}&s=${s}` : null;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#FBFBFA] px-6">
      <div className="w-full max-w-sm text-center space-y-5">
        <h1 className="text-2xl font-semibold text-slate-900">Check in with FocusX</h1>
        {appLink && webLink ? (
          <>
            <p className="text-slate-600">Check in or out at this library, here or in the FocusX app.</p>
            <a
              href={webLink}
              className="block w-full rounded-2xl bg-[#2781CA] py-3.5 text-white font-semibold hover:opacity-90"
            >
              Continue on the website
            </a>
            <a
              href={appLink}
              className="block w-full rounded-2xl border border-[#2781CA] py-3.5 text-[#2781CA] font-semibold hover:bg-[#2781CA]/5"
            >
              Open FocusX app
            </a>
          </>
        ) : (
          <p className="text-slate-600">This QR link is incomplete. Scan the QR again from the FocusX app.</p>
        )}
        <a href={PLAY_URL} className="block text-sm font-semibold text-[#2781CA]">
          Don&apos;t have the app? Get it on Google Play
        </a>
      </div>
    </main>
  );
}
