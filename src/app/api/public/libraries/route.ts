import { NextResponse } from 'next/server';
import { hasLibraryNearSecret, publicListings } from '@/lib/librarynear';

export const dynamic = 'force-dynamic';

/** Approved libraries and their bookable plans. Public: the library pages show the same data. */
export async function GET(req: Request) {
  const id = new URL(req.url).searchParams.get('id')?.trim();
  if (id && id.length > 64) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  try {
    return NextResponse.json(
      { libraries: await publicListings({ id: id || undefined, withPhones: hasLibraryNearSecret(req) }) },
      // LibraryNear reads this right after a price change, so it must never be a stale copy.
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    console.error('[GET /api/public/libraries]', error);
    return NextResponse.json({ error: 'Temporarily unavailable' }, { status: 503 });
  }
}
