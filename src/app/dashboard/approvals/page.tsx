import { plural } from "@/lib/format";
import { getSession } from "@/app/actions/auth-actions";
import prisma from "@/lib/prisma";
import { redirect } from "next/navigation";
import ApprovalActions from "./ApprovalActions";
import StudentProfileTrigger from "./StudentProfileTrigger";
import { calculateBookingTotal } from "@/lib/pricing-utils";
import { AlertTriangle, UserCheck, ShieldCheck, Phone, CheckCircle2, XCircle, Clock } from "lucide-react";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { formatStandardDate } from "@/lib/date-utils";
import { hasPermission } from "@/lib/permissions";

export default async function PendingApprovalsPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const library = await getActiveLibrary(session);
  if (!library) redirect("/onboarding");

  const canView = await hasPermission(session, library.id, 'approvals.view');
  if (!canView) redirect("/dashboard");

  const pendingBookings = await prisma.booking.findMany({
    where: {
      libraryId: library.id,
      status: "PENDING_PAYMENT"
    },
    include: {
      student: true,
      plan: true,
      seat: true,
      standaloneLocker: true,
      // The quoted price is the source of truth for what this booking costs.
      bookingIntent: { select: { expectedAmountPaise: true, operation: true } }
    },
    orderBy: { createdAt: "desc" }
  });

  // Each student's current plan here, so the summary can show where a renewal starts.
  const currentPlans = pendingBookings.length === 0 ? [] : await prisma.booking.findMany({
    where: {
      libraryId: library.id,
      studentId: { in: pendingBookings.map((b) => b.studentId) },
      status: "CONFIRMED",
      endTime: { gt: new Date() },
    },
    select: { studentId: true, endTime: true },
    orderBy: { endTime: "desc" },
  });
  const currentPlanEnd = new Map<string, string>();
  for (const plan of currentPlans) {
    if (!currentPlanEnd.has(plan.studentId)) currentPlanEnd.set(plan.studentId, plan.endTime.toISOString());
  }

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-3xl font-heading font-semibold text-foreground">Approvals</h1>
        <p className="text-muted-foreground mt-1">Review and approve &ldquo;Pay at Reception&rdquo; requests.</p>
      </div>

      <div className="bg-card border border-border rounded-xl overflow-hidden shadow-sm rise-in">
        {pendingBookings.length === 0 ? (
          <div className="p-12 text-center flex flex-col items-center">
            <Clock className="w-8 h-8 text-muted-foreground mb-4" aria-hidden="true" />
            <h3 className="text-xl font-semibold text-foreground mb-2">No pending requests</h3>
            <p className="text-muted-foreground">When students request a seat via &ldquo;Pay at Reception&rdquo;, it will appear here for your approval.</p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {pendingBookings.map((b) => (
              <li key={b.id} data-testid={`booking-${b.id}`} className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <StudentProfileTrigger studentId={b.studentId}>
                    <span className="text-[17px] font-semibold text-foreground hover:text-primary">{b.student.name}</span>
                  </StudentProfileTrigger>
                  <p className="mt-1 text-[14px] text-muted-foreground">
                    {b.plan.name} · {plural(b.plan.validityDays, "day")} · {b.seat ? `Seat ${b.seat.name}` : "Flexible desk"}
                    {b.hasLocker ? " · with locker" : ""}
                    {b.standaloneLocker ? ` · locker ${b.standaloneLocker.name}` : ""}
                  </p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">
                    {b.student.phone ? `${b.student.phone} · ` : ""}Requested {new Date(b.createdAt).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-6 sm:justify-end">
                  <div className="text-right">
                    <p className="font-heading text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-foreground">₹{calculateBookingTotal(b).toLocaleString("en-IN")}</p>
                    <p className="mt-1 text-[12px] text-muted-foreground">to collect</p>
                  </div>
                  <ApprovalActions
                    bookingId={b.id}
                    totalAmount={calculateBookingTotal(b)}
                    summary={{
                      studentName: b.student.name,
                      planName: b.plan.name,
                      validityDays: b.plan.validityDays,
                      seatLabel: b.seat ? `Seat ${b.seat.name}` : "Flexible desk",
                      lockerLabel: b.standaloneLocker ? `Locker ${b.standaloneLocker.name}` : b.hasLocker ? "With locker" : null,
                      requestedStart: b.startTime.toISOString(),
                      currentPlanEnd: currentPlanEnd.get(b.studentId) ?? null,
                      datesLocked: b.bookingIntent?.operation === "UPGRADE_PLAN" || b.bookingIntent?.operation === "CHANGE_PLAN",
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
