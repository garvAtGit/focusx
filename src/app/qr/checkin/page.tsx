import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Check in - FocusX",
  robots: { index: false, follow: false },
};

const PLAY_URL = "https://play.google.com/store/apps/details?id=in.focusx.www.twa";

/**
 * Opened when a library's printed check-in QR is scanned with the phone's own camera
 * instead of the FocusX app. Hands the scan to the app; checking in happens there.
 */
export default async function PrintedQrLanding({ searchParams }: { searchParams: Promise<{ r?: string; s?: string }> }) {
  const { r, s } = await searchParams;
  const valid = typeof r === "string" && /^desk:[A-Za-z0-9_-]{1,60}$/.test(r) && typeof s === "string" && /^[A-Za-z0-9_-]{24}$/.test(s);
  const appLink = valid ? `focusx://checkin?r=${encodeURIComponent(r!)}&s=${s}` : null;

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#FBFBFA] px-6">
      <div className="w-full max-w-sm text-center space-y-5">
        <h1 className="text-2xl font-semibold text-slate-900">Check in with FocusX</h1>
        {appLink ? (
          <>
            <p className="text-slate-600">Open the FocusX app to check in or out at this library.</p>
            <a
              href={appLink}
              className="block w-full rounded-2xl bg-[#2781CA] py-3.5 text-white font-semibold hover:opacity-90"
            >
              Open FocusX app
            </a>
            <p className="text-sm text-slate-500">
              Or open the app, tap <b>Check in with code</b> and scan the QR there.
            </p>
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
