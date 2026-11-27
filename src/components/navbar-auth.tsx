import { getSession } from "@/app/actions/auth-actions";
import prisma from "@/lib/prisma";
import { UserNav } from "@/components/user-nav";
import Link from "next/link";
import { NotificationBell } from "./NotificationBell";
import { NotificationProvider } from "./notifications/NotificationProvider";
import { AccessQRModal } from "./AccessQRModal";
import type { Notification } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { generateEntryQR } from '@/app/actions/hardware-actions';

export async function NavbarAuth() {
  const session = await getSession();
  let notifications: Notification[] = [];
  let user = null;
  let activeBooking = null;
  let initialQrPayload = undefined;

  if (session?.userId) {
    user = await prisma.user.findUnique({ where: { id: session.userId } });
    notifications = await prisma.notification.findMany({
      where: {
        OR: [{ userId: session.userId }, { studentId: session.userId }],
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
    });
    
    // Find the user's most recent active booking to provide library context for the QR Code icon
    activeBooking = await prisma.booking.findFirst({
      where: { 
        studentId: session.userId,
        status: "CONFIRMED",
        endTime: { gt: new Date() }
      },
      orderBy: { createdAt: 'desc' }
    });

    if (activeBooking) {
      const qrResult = await generateEntryQR(activeBooking.libraryId, "MAIN_GATE", session.userId);
      if (qrResult.success && qrResult.qrPayload) {
        initialQrPayload = qrResult.qrPayload;
      }
    }
  }

  if (session && user) {
    return (
      <NotificationProvider userId={session.userId} initialNotifications={notifications}>
        <div className="flex items-center gap-1 sm:gap-2">
          <AccessQRModal 
            libraryId={activeBooking?.libraryId || ""} 
            studentId={session.userId} 
            initialQrPayload={initialQrPayload}
            iconOnly 
          />
          <NotificationBell />
          <UserNav user={user} />
        </div>
      </NotificationProvider>
    );
  }

  return (
    <div className="flex items-center gap-1 sm:gap-2">
      <div className="hidden sm:block">
        <AccessQRModal libraryId="" studentId="" iconOnly />
      </div>
      <a href="https://play.google.com/store/apps/details?id=in.focusx.www.twa" aria-label="Get FocusX on Google Play" className="hidden sm:inline-flex min-h-11 items-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        <img src="https://play.google.com/intl/en_us/badges/static/images/badges/en_badge_web_generic.png" alt="Get it on Google Play" width={129} height={50} />
      </a>
      <Link href="/login" className="ml-1 sm:ml-2">
        <Button className="h-10 px-5 rounded-full font-medium text-sm">
          Sign in
        </Button>
      </Link>
    </div>
  );
}
