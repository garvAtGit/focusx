// POST { entries: [...] } -> { ackSeq, stored, pending }
// The reader sends everything after its last ack, oldest first, at most 100 at a
// time, and may resend: entries are stored once per (reader, epoch, seq). The ack
// depends only on storage. Attendance is processed after storing; entries the
// attendance rules refuse keep their outcome and never hold up the queue.
import { parseJournalBatch } from "@/lib/reader-v6/journal";
import { processPendingAttendance, storeJournal } from "@/lib/reader-v6/service";
import { failure, json, readJson, readerGuard } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request) {
  const g = await readerGuard(req);
  if ("response" in g) return g.response;
  const body = await readJson(req, 64 * 1024);
  if (body === undefined) return json({ error: "Body must be JSON, at most 64 KB" }, 400);
  const parsed = parseJournalBatch(body);
  if (!parsed.ok) return json({ error: parsed.error }, 400);
  let stored: Awaited<ReturnType<typeof storeJournal>>;
  try {
    stored = await storeJournal(g.principal, parsed.entries);
  } catch (err) {
    return failure("reader_v6.journal_store_failed", err, { relayId: g.principal.relayId });
  }
  // Stored and acked. Attendance errors from here on do not change the answer.
  let pending = false;
  try {
    pending = (await processPendingAttendance(g.principal)).pending;
  } catch (err) {
    pending = true;
    logger.error("reader_v6.attendance_batch_failed", { relayId: g.principal.relayId, message: (err as Error).message });
  }
  return json({ ackSeq: Number(stored.ackSeq), stored: stored.stored, pending });
}
