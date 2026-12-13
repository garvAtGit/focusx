import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/app/actions/auth-actions";
import prisma from "@/lib/prisma";
import { checkinFromParams } from "@/lib/checkin-qr";
import { ScanClient } from "./ScanClient";

export const metadata: Metadata = { title: "Scan to check in | FocusX", robots: { index: false } };

type Params = { r?: string | string[]; s?: string | string[]; c?: string | string[] };

export default async function ScanPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  // Set when the printed QR was opened with the phone's own camera (via /qr/checkin).
  const linked = checkinFromParams(params);
  const session = await getSession();
  if (!session?.userId) {
    const q = linked ? "?" + new URLSearchParams({ r: linked.reader, ...("poster" in linked ? { s: linked.poster } : { c: linked.code }) }) : "";
    redirect(`/login?returnUrl=${encodeURIComponent("/student/scan" + q)}`);
  }

  const bookings = await prisma.booking.findMany({
    where: { studentId: session.userId, status: "CONFIRMED", endTime: { gt: new Date() } },
    select: { library: { select: { id: true, name: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  const libraries = [...new Map(bookings.map((b) => [b.library.id, b.library])).values()];

  return <ScanClient linked={linked} libraries={libraries} />;
}
