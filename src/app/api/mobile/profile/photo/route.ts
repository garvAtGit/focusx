export const dynamic = 'force-dynamic';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { uploadImage } from '@/lib/imagekit';
import { invalidateStudentsCache } from '@/lib/student-cache';
import { createRequestTimer, verifyMobileToken } from '@/lib/mobile-request';


/**
 * Change the profile photo from the app: images only, stored on ImageKit, URL
 * saved on the user. There is no size rule of our own; the app resizes and
 * compresses photos before upload (about 200-600 KB), well under the 4.5 MB
 * request limit of the hosting platform.
 */
export async function POST(req: Request) {
  const timer = createRequestTimer(req);
  try {
    const auth = await verifyMobileToken(req);
    if (!auth.ok) return timer.apply(auth.response);

    const user = await prisma.user.findUnique({ where: { authId: auth.user.uid }, select: { id: true } });
    if (!user) return timer.apply(NextResponse.json({ error: 'User not found' }, { status: 404 }));

    const form = await req.formData().catch(() => null);
    const file = form?.get('photo');
    if (!(file instanceof File) || file.size === 0) {
      return timer.apply(NextResponse.json({ error: 'Choose a photo to upload.' }, { status: 400 }));
    }
    if (!file.type.startsWith('image/')) {
      return timer.apply(NextResponse.json({ error: 'Profile photo must be an image.' }, { status: 400 }));
    }

    const url = await uploadImage(
      Buffer.from(await file.arrayBuffer()),
      `profile_${user.id}_${Date.now()}`,
      `/profiles/history/${user.id}`,
      file.type || 'image/jpeg',
    );
    await prisma.user.update({ where: { id: user.id }, data: { profilePhotoUrl: url } });
    timer.mark('upload');

    // Library staff lists show the photo; refresh those caches.
    const bookings = await prisma.booking.findMany({
      where: { studentId: user.id, status: { in: ['CONFIRMED', 'PENDING_PAYMENT'] } },
      select: { libraryId: true },
      distinct: ['libraryId'],
    });
    await Promise.all(bookings.map((b) => invalidateStudentsCache(b.libraryId))).catch(() => {});

    return timer.apply(NextResponse.json({ success: true, profilePhotoUrl: url }));
  } catch (error) {
    console.error('Mobile profile photo upload error:', error);
    return timer.apply(NextResponse.json({ error: 'Could not update your photo. Please try again.' }, { status: 500 }));
  }
}
