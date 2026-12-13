import { NextResponse } from "next/server";
import { authenticateMobileRequest } from "@/lib/mobile-auth";
import { freeLockers } from "@/lib/add-locker";

export const dynamic = "force-dynamic";

/** Free lockers right now, for the app's checkout. Booking checks again before giving one out. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  return NextResponse.json({ lockers: await freeLockers(id) }, { headers: { "Cache-Control": "private, no-store" } });
}
