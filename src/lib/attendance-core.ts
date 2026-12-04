import prisma from "@/lib/prisma";
import { CheckinStatus } from "@prisma/client";

export type AttendanceIntent = {
  studentId: string;
  libraryId: string;
  doorId: string;
  action: "CHECK_IN" | "CHECK_OUT";
  method: string;
  eventId?: string;
  relayId?: string;
  timestamp?: Date;
  authRevision?: number;
  offlineDecision?: string;
  /**
   * The phone recorded this at the door while offline and is syncing it now.
   * `timestamp` is then the moment it happened. The log keeps that time, is
   * flagged isOfflineSync, and no door command is sent (the door was already
   * opened over Bluetooth at the time).
   */
  isOfflineSync?: boolean;
  /**
   * false = record the event against relayId without queueing a door command.
   * v6 readers do not poll pendingCommand, and a stale command must not open a
   * door if that relay is later flashed back to firmware that does. Default true.
   */
  openDoor?: boolean;
};

export async function processAttendanceIntent(intent: AttendanceIntent) {
  const { studentId, libraryId, doorId, action, method, eventId, relayId } = intent;

  // 1. Idempotency Check
  if (eventId) {
    const existingLog = await prisma.checkinLog.findUnique({
      where: { eventId },
      select: { status: true, id: true }
    });
    if (existingLog) {
      return { 
        success: true, 
        status: existingLog.status, 
        message: "ALREADY_PROCESSED",
        logId: existingLog.id 
      };
    }

    const existingEntry = await prisma.entryLog.findUnique({
      where: { eventId },
      select: { status: true, reason: true }
    });
    if (existingEntry && existingEntry.status === "DENIED") {
      return {
        success: false,
        error: existingEntry.reason || "ALREADY_PROCESSED_DENIED",
        code: "ALREADY_PROCESSED_DENIED"
      };
    }
  }

  // 2. Eligibility / Active Booking
  const now = intent.timestamp || new Date();
  const activeBooking = await prisma.booking.findFirst({
    where: {
      studentId,
      libraryId,
      status: "CONFIRMED",
      startTime: { lte: now },
      endTime: { gte: now },
      isPaused: false
    }
  });

  if (!activeBooking) {
    // Log denied entry
    if (eventId) {
      try {
        await prisma.entryLog.create({
          data: {
            libraryId,
            userId: studentId,
            doorId,
            timestamp: now,
            status: "DENIED",
            reason: "Access Denied: No active plan at this time.",
            eventId
          }
        });
      } catch (e: any) {
        if (e.code !== 'P2002') throw e;
      }
    } else {
      await prisma.entryLog.create({
        data: {
          libraryId,
          userId: studentId,
          doorId,
          timestamp: now,
          status: "DENIED",
          reason: "Access Denied: No active plan at this time."
        }
      });
    }
    return { success: false, error: "Access Denied: No active plan at this time.", code: "NO_ACTIVE_PLAN" };
  }

  // 3. Concurrency-Safe Transaction
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);

  try {
    const txResult = await prisma.$transaction(async (tx) => {
      // Find the authoritative current state (absolute latest log)
      const lastLog = await tx.checkinLog.findFirst({
        where: { 
          studentId, 
          libraryId
        },
        orderBy: { timestamp: 'desc' },
      });

      const isInside = lastLog?.status === "CHECK_IN";

      // 4. Enforce Explicit Action Semantics
      if (action === "CHECK_IN" && isInside) {
        throw new Error("ALREADY_CHECKED_IN");
      }
      if (action === "CHECK_OUT" && !isInside) {
        throw new Error("ALREADY_CHECKED_OUT");
      }

      const timestamp = intent.isOfflineSync && intent.timestamp ? intent.timestamp : new Date();

      // An offline event older than the latest known state would rewrite history.
      if (intent.isOfflineSync && lastLog && lastLog.timestamp > timestamp) {
        throw new Error("STALE_OFFLINE_EVENT");
      }

      const newCheckinLog = await tx.checkinLog.create({
        data: {
          studentId,
          libraryId,
          relayId,
          eventId, // Unique constraint enforces idempotency against races
          status: action,
          isOfflineSync: intent.isOfflineSync === true,
          timestamp
        },
      });

      await tx.entryLog.create({
        data: {
          libraryId,
          userId: studentId,
          doorId,
          timestamp,
          status: action === "CHECK_IN" ? "IN" : "OUT",
          reason: method,
          eventId: eventId ? eventId : undefined
        }
      });

      const logicalEventId = `checkinlog_${newCheckinLog.id}`;
      const outbox = await tx.realtimeOutbox.create({
        data: {
          eventId: logicalEventId,
          checkinLogId: newCheckinLog.id,
          studentId: studentId,
          type: "REALTIME",
          payload: JSON.parse(JSON.stringify({
            status: action,
            timestamp: timestamp.toISOString(),
            libraryId,
            logId: newCheckinLog.id,
            doorId,
            method
          }))
        }
      });

      return {
        newStatus: action,
        logId: newCheckinLog.id,
        outboxEventId: logicalEventId,
        timestamp,
      };
    }, {
      isolationLevel: 'Serializable',
      maxWait: 10000,
      timeout: 20000,
    });

    // 5. Publish Realtime & Post-Processing
    try {
      const { notifyAttendanceEvent } = await import("@/lib/notification-triggers");
      await notifyAttendanceEvent({
        checkinLogId: txResult.logId,
        studentId,
        libraryId,
        status: action,
        timestamp: txResult.timestamp,
        isOfflineSync: intent.isOfflineSync === true,
      });
    } catch (notifErr) {
      console.warn("[attendance-core] Attendance notification trigger warning:", notifErr);
    }

    try {
      const { publishOutbox } = await import("@/lib/realtime-publisher");
      await publishOutbox(txResult.outboxEventId);
    } catch (e) {
      console.error("[processAttendanceIntent] Realtime publish failed:", e);
    }

    try {
      const { invalidateStudentsCache } = await import("@/lib/student-cache");
      await invalidateStudentsCache(libraryId);
    } catch (e) {
      console.warn("[processAttendanceIntent] Invalidate student cache failed:", e);
    }

    if (txResult.newStatus === "CHECK_IN") {
      try {
        const { updateStreak } = await import("@/lib/streak-utils");
        await updateStreak(studentId, now);
      } catch (e) {
        console.error("[processAttendanceIntent] Update streak failed:", e);
      }
    }

    // Never open a door for an event synced after the fact.
    if (relayId && !intent.isOfflineSync && intent.openDoor !== false) {
      const command = txResult.newStatus === "CHECK_IN" ? "open_in" : "open_out";
      try {
        await prisma.relay.update({
          where: { id: relayId },
          data: { pendingCommand: command }
        });
      } catch (e) {
        console.error("[processAttendanceIntent] Set pendingCommand failed:", e);
      }
    }

    if (txResult.newStatus === "CHECK_OUT") {
      try {
        const { checkDurationAndNotify } = await import("@/lib/notification-utils");
        void checkDurationAndNotify(studentId, libraryId);
      } catch (e) {
        console.error("[processAttendanceIntent] checkDurationAndNotify failed:", e);
      }
    }

    return { 
      success: true, 
      status: txResult.newStatus, 
      message: txResult.newStatus === "CHECK_IN" ? "ENTRY_GRANTED" : "EXIT_GRANTED" 
    };

  } catch (error: unknown) {
    const err = error as { code?: string; message?: string };
    
    if (err.code === 'P2002') { // Unique constraint failed on eventId
      const originalLog = await prisma.checkinLog.findUnique({
        where: { eventId: eventId! },
        select: { status: true, id: true }
      });
      if (originalLog) {
        return { 
          success: true, 
          status: originalLog.status, 
          message: "ALREADY_PROCESSED",
          logId: originalLog.id 
        };
      }
      
      const originalEntry = await prisma.entryLog.findUnique({
        where: { eventId: eventId! },
        select: { status: true, reason: true }
      });
      if (originalEntry && originalEntry.status === "DENIED") {
        return {
          success: false,
          error: originalEntry.reason || "ALREADY_PROCESSED_DENIED",
          code: "ALREADY_PROCESSED_DENIED"
        };
      }
    }
    
    if (err.message === "STALE_OFFLINE_EVENT") {
      return { success: false, error: "This offline check-in is older than your latest attendance.", code: "STALE_OFFLINE_EVENT" };
    }

    if (err.message === "ALREADY_CHECKED_IN" || err.message === "ALREADY_CHECKED_OUT") {
      if (eventId) {
        const originalLog = await prisma.checkinLog.findUnique({
          where: { eventId: eventId },
          select: { status: true, id: true }
        });
        if (originalLog) {
          return { 
            success: true, 
            status: originalLog.status, 
            message: "ALREADY_PROCESSED",
            logId: originalLog.id 
          };
        }
      }
      return { 
        success: false, 
        error: err.message, 
        code: err.message 
      };
    }

    throw error;
  }
}
