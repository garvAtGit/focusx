// GET  -> { url, libraryName }: the link printed in the library's fixed check-in QR.
// POST -> { url, libraryName }: Replace QR. Every printed copy stops working at once.
// Staff only. GET needs attendance.view or attendance.manage; POST needs attendance.manage.
import { NextResponse } from "next/server";
import { getSession } from "@/app/actions/auth-actions";
import { getActiveLibrary } from "@/lib/dashboard-utils";
import { hasPermission } from "@/lib/permissions";
import { currentPosterQr, replaceDeskKey } from "@/lib/reader-v6/service";
import { kekGuard, failure } from "@/lib/reader-v6/http";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

async function staffLibrary(manage: boolean) {
  const session = await getSession();
  if (!session) return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401, headers: NO_STORE }) };
  const library = await getActiveLibrary(session);
  if (!library) return { error: NextResponse.json({ error: "Library not found" }, { status: 404, headers: NO_STORE }) };
  const allowed = manage
    ? await hasPermission(session, library.id, "attendance.manage")
    : (await hasPermission(session, library.id, "attendance.view")) || (await hasPermission(session, library.id, "attendance.manage"));
  if (!allowed) return { error: NextResponse.json({ error: "You don't have permission to do this." }, { status: 403, headers: NO_STORE }) };
  return { library };
}

async function answer(libraryId: string, libraryName: string) {
  const qr = await currentPosterQr(libraryId);
  if (!qr) return NextResponse.json({ error: "Check-in codes are switched off for this library" }, { status: 409, headers: NO_STORE });
  return NextResponse.json({ url: qr.url, libraryName }, { headers: NO_STORE });
}

export async function GET() {
  const k = kekGuard();
  if (k) return k;
  const s = await staffLibrary(false);
  if (s.error) return s.error;
  try {
    return await answer(s.library.id, s.library.name);
  } catch (err) {
    return failure("reader_v6.printed_qr_get_failed", err, { libraryId: s.library.id });
  }
}

export async function POST() {
  const k = kekGuard();
  if (k) return k;
  const s = await staffLibrary(true);
  if (s.error) return s.error;
  try {
    await replaceDeskKey(s.library.id);
    return await answer(s.library.id, s.library.name);
  } catch (err) {
    return failure("reader_v6.printed_qr_replace_failed", err, { libraryId: s.library.id });
  }
}
