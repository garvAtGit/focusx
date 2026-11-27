import { alertOnQueueBacklog } from '@/lib/queue-alerts';
import { isAuthorizedCron } from '@/lib/cron-auth';
import { NextResponse, type NextRequest } from "next/server"
import { expireStaleBookingIntents } from "@/lib/booking-authority"
import { processRefundTasks } from "@/lib/refund-worker"

export const maxDuration = 60

export async function GET(request: NextRequest) {
  if (!isAuthorizedCron(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  try {
  await alertOnQueueBacklog('refunds');
    const [refunds, expiredIntents] = await Promise.all([
      processRefundTasks(50),
      expireStaleBookingIntents(100),
    ])
    return NextResponse.json({
      ok: true,
      refunds,
      expiredIntents,
    })
  } catch (error) {
    console.error("Refund cron failed:", error)
    return NextResponse.json(
      { error: "Refund processing failed" },
      { status: 500 },
    )
  }
}
