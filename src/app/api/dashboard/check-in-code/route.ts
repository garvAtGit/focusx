// GET -> { code, reader, expiresAtMs, serverNowMs, stepSeconds, libraryName }
// The active library's rotating check-in code for the desk screen. Staff only
// (attendance.view or attendance.manage). The key never leaves the server.
import { NextResponse } from "next/server";
import { getSession } from "@/app/actions/auth-actions";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { hasPermission } from "@/lib/permissions";
import { currentDeskCode } from "@/lib/reader-v6/service";
import { kekGuard, failure } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

export async function GET() {
  const k = kekGuard();
  if (k) return k;
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE });
  const library = await getActiveLibrary(session);
  if (!library) return NextResponse.json({ error: "Library not found" }, { status: 404, headers: NO_STORE });
  const allowed =
    (await hasPermission(session, library.id, "attendance.view")) ||
    (await hasPermission(session, library.id, "attendance.manage"));
  if (!allowed) return NextResponse.json({ error: "Forbidden" }, { status: 403, headers: NO_STORE });
  try {
    const now = Date.now();
    const c = await currentDeskCode(library.id, now);
    if (!c) return NextResponse.json({ error: "Check-in code is switched off" }, { status: 409, headers: NO_STORE });
    return NextResponse.json({ ...c, serverNowMs: now, libraryName: library.name }, { headers: NO_STORE });
  } catch (err) {
    return failure("reader_v6.desk_code_failed", err, { libraryId: library.id });
  }
}
