"use client";
import { useConfirm } from "@/components/ui/confirm-dialog";

import { useState } from "react";
import { XCircle, CheckCircle, Loader2 } from "lucide-react";
import { toast } from "react-hot-toast";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { endOfDayIST, getTodayISTDateString } from "@/lib/date-utils";

export type ApprovalSummary = {
  studentName: string;
  planName: string;
  validityDays: number;
  seatLabel: string;
  lockerLabel: string | null;
  requestedStart: string;
  currentPlanEnd: string | null;
  /** Plan changes keep their original dates. */
  datesLocked: boolean;
};

/** The IST calendar day of an instant, as "YYYY-MM-DD". */
function istDay(iso: string): string {
  const ist = new Date(new Date(iso).getTime() + 5.5 * 60 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

function formatDay(date: Date): string {
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

function getApiError(payload: unknown) {
  if (typeof payload !== "object" || payload === null) return null;

  const error = (payload as Record<string, unknown>).error;
  return typeof error === "string" ? error : null;
}

export default function ApprovalActions({ bookingId, totalAmount, summary }: { bookingId: string, totalAmount: number, summary: ApprovalSummary }) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [showDrawer, setShowDrawer] = useState(false);
  const [cashInput, setCashInput] = useState<string>(totalAmount.toString());
  const [onlineInput, setOnlineInput] = useState<string>("0");
  const requestedDay = istDay(summary.requestedStart);
  const [startDay, setStartDay] = useState<string>(requestedDay);
  const [todayDay] = useState(getTodayISTDateString);
  const router = useRouter();

  const startsAt = new Date(`${startDay || requestedDay}T00:00:00+05:30`);
  const endsAt = endOfDayIST(startsAt, Math.max(0, summary.validityDays - 1));
  const currentPlanEnd = summary.currentPlanEnd ? new Date(summary.currentPlanEnd) : null;
  const overlapsCurrentPlan = currentPlanEnd !== null && startsAt <= currentPlanEnd;
  const alreadyOver = startDay !== requestedDay && istDay(endsAt.toISOString()) < todayDay;
  const paidRupees = Number(cashInput || 0) + Number(onlineInput || 0);
  const dueRupees = Math.max(0, totalAmount - paidRupees);

  const handleApprove = async () => {
    setIsProcessing(true);
    const cashPaise = Math.round(Number(cashInput || 0) * 100);
    const onlinePaise = Math.round(Number(onlineInput || 0) * 100);
    const totalPaise = totalAmount * 100;
    const duePaise = Math.max(0, totalPaise - (cashPaise + onlinePaise));

    try {
      const res = await fetch("/api/admin/booking/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          bookingId, 
          paymentMethod: cashPaise >= onlinePaise ? "CASH" : "ONLINE_TRANSFER",
          amountPaidCashPaise: cashPaise,
          amountPaidOnlinePaise: onlinePaise,
          amountDuePaise: duePaise,
          // Only send a date when staff changed it; otherwise the request's own dates apply.
          ...(startDay && startDay !== requestedDay ? { startDate: startDay } : {}),
        })
      });
      const data: unknown = await res.json();
      if (res.ok) {
        toast.success("Booking approved and activated successfully!");
        setShowDrawer(false);
        router.refresh();
      } else {
        toast.error(getApiError(data) ?? "Failed to approve booking.");
      }
    } catch {
      toast.error("An error occurred");
    } finally {
      setIsProcessing(false);
    }
  };

  const confirmAction = useConfirm();

  const handleReject = async () => {
    if (!(await confirmAction({ title: "Reject this request?", description: "This booking request will be cancelled.", confirmLabel: "Reject request", destructive: true }))) return;
    setIsProcessing(true);
    try {
      const res = await fetch("/api/admin/booking/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bookingId })
      });
      const data: unknown = await res.json();
      if (res.ok) {
        toast.success("Booking rejected.");
        router.refresh();
      } else {
        toast.error(getApiError(data) ?? "Failed to reject booking.");
      }
    } catch {
      toast.error("An error occurred");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setShowDrawer(true)}
          disabled={isProcessing}
          className="flex h-10 items-center justify-center gap-1.5 px-4 bg-primary text-primary-foreground hover:bg-primary/90 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
        >
          <CheckCircle className="w-4 h-4" />
          Approve
        </button>
        <button
          onClick={handleReject}
          disabled={isProcessing}
          className="flex h-10 items-center justify-center gap-1.5 px-3 text-red-700 hover:bg-muted rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
        >
          <XCircle className="w-4 h-4" />
          Reject
        </button>
      </div>

      <Dialog open={showDrawer} onOpenChange={setShowDrawer}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Approve & collect payment</DialogTitle>
            <DialogDescription>Check the dates and amount, then activate the plan.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-2">
            <div className="flex flex-col gap-2">
              <label htmlFor={`start-${bookingId}`} className="text-sm font-semibold">Start date</label>
              <input
                id={`start-${bookingId}`}
                type="date"
                value={startDay}
                disabled={summary.datesLocked}
                onChange={(e) => setStartDay(e.target.value)}
                className="w-full p-2 border rounded-md disabled:opacity-60"
              />
              {alreadyOver && (
                <p className="text-xs text-red-700">With this start date the plan would already be over.</p>
              )}
              {summary.datesLocked && (
                <p className="text-xs text-muted-foreground">Plan changes keep their original dates.</p>
              )}
            </div>

            <div className="rounded-lg border border-border bg-muted/40 p-4 text-sm" data-testid="approval-summary">
              <p className="font-semibold text-foreground">{summary.studentName}</p>
              <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
                <dt className="text-muted-foreground">Plan</dt>
                <dd className="text-right font-medium">{summary.planName}</dd>
                <dt className="text-muted-foreground">Validity</dt>
                <dd className="text-right font-medium">{summary.validityDays} {summary.validityDays === 1 ? "day" : "days"}</dd>
                <dt className="text-muted-foreground">Starts</dt>
                <dd className="text-right font-medium">{formatDay(startsAt)}</dd>
                <dt className="text-muted-foreground">Ends</dt>
                <dd className="text-right font-medium">{formatDay(endsAt)}</dd>
                <dt className="text-muted-foreground">Seat</dt>
                <dd className="text-right font-medium">{summary.seatLabel}</dd>
                {summary.lockerLabel && (
                  <>
                    <dt className="text-muted-foreground">Locker</dt>
                    <dd className="text-right font-medium">{summary.lockerLabel}</dd>
                  </>
                )}
                <dt className="text-muted-foreground">Total</dt>
                <dd className="text-right font-medium">₹{totalAmount.toLocaleString("en-IN")}</dd>
                <dt className="text-muted-foreground">Collected</dt>
                <dd className="text-right font-medium">₹{paidRupees.toLocaleString("en-IN")}</dd>
                <dt className="font-semibold">Due after this</dt>
                <dd className={`text-right font-semibold ${dueRupees > 0 ? "text-amber-700" : "text-primary"}`}>₹{dueRupees.toLocaleString("en-IN")}</dd>
              </dl>
              {currentPlanEnd && (
                <p className={`mt-3 text-xs ${overlapsCurrentPlan ? "text-red-700" : "text-muted-foreground"}`}>
                  Current plan ends {formatDay(currentPlanEnd)}.
                  {overlapsCurrentPlan ? " Pick a start date after that." : ""}
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold">Cash received (₹)</label>
                <input
                  type="number"
                  min="0"
                  aria-label="Cash received in rupees"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                  className="w-full p-2 border rounded-md"
                />
              </div>
              <div className="flex flex-col gap-2">
                <label className="text-sm font-semibold">Online received (₹)</label>
                <input
                  type="number"
                  min="0"
                  aria-label="Online received in rupees"
                  value={onlineInput}
                  onChange={(e) => setOnlineInput(e.target.value)}
                  className="w-full p-2 border rounded-md"
                />
              </div>
            </div>
            <button
              onClick={handleApprove}
              disabled={isProcessing || !startDay || alreadyOver || (overlapsCurrentPlan && startDay !== requestedDay)}
              className="w-full mt-1 py-3 bg-primary text-primary-foreground rounded-lg font-semibold flex justify-center items-center hover:opacity-90 transition-opacity disabled:opacity-50"
            >
              {isProcessing && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Confirm & activate
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
