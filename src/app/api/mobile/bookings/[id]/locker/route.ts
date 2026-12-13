import { NextResponse } from "next/server";
import { authenticateMobileRequest } from "@/lib/mobile-auth";
import { addLockerToBooking, lockerOptions } from "@/lib/add-locker";

export const dynamic = "force-dynamic";
const NO_STORE = { headers: { "Cache-Control": "private, no-store" } };

/** Lockers this student can add to their running plan, priced for the days left. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const options = await lockerOptions(id, auth.userId);
  if (!options) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  return NextResponse.json(options, NO_STORE);
}

/** Body: { standaloneLockerId } or { seatLocker: true }, and method ONLINE | RECEPTION. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(req, { checkRevoked: true });
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => null);
  if (body?.method !== "ONLINE" && body?.method !== "RECEPTION") return NextResponse.json({ error: "Choose how to pay" }, { status: 400 });
  // Always as a student: staff add lockers from the dashboard, never for someone else here.
  const result = await addLockerToBooking(
    { userId: auth.userId, role: "STUDENT", email: null, phone: null, employerLibraryId: null },
    {
      bookingId: id,
      standaloneLockerId: typeof body.standaloneLockerId === "string" ? body.standaloneLockerId : null,
      attachedLocker: body.seatLocker === true,
      paymentMode: body.method,
      fromApp: true,
    },
  );
  return NextResponse.json(result, { status: result.success ? 200 : 409, ...NO_STORE });
}
