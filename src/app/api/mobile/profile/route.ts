import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { adminAuth } from '@/lib/firebase/firebaseAdmin';
import { syncUserOnSignup } from '@/app/actions/auth-actions';
import { authFailureResponse } from '@/lib/mobile-request';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;
    try {
      decodedToken = await adminAuth!.verifyIdToken(token);
    } catch (error) {
      return authFailureResponse(error);
    }

    let user = await prisma.user.findUnique({
      where: { authId: decodedToken.uid },
    });

    if (!user) {
      const phone = decodedToken.phone_number || '';
      // Try to link existing offline account to this authId without changing their name
      const syncResult = await syncUserOnSignup(token, phone);
      
      if (syncResult.error) {
        return NextResponse.json({ error: syncResult.error }, { status: 409 });
      }
      
      if (syncResult.success) {
        user = await prisma.user.findUnique({
          where: { authId: decodedToken.uid },
        });
      }
    }

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // Return the profile data expected by the mobile app
    return NextResponse.json({
      id: user.id,
      name: user.name || '',
      email: user.email,
      profilePhotoUrl: user.profilePhotoUrl,
      role: user.role,
      uniqueId: user.uniqueId,
      username: user.username,
      usernameConfirmed: user.usernameConfirmed,
      phone: user.phone ?? decodedToken.phone_number ?? null,
      guardianName: user.guardianName ?? null,
      guardianContactNumber: user.guardianContactNumber ?? null,
      targetExam: user.targetExam ?? null,
    });
  } catch (error) {
    console.error("Mobile profile fetch error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}


export async function POST(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;
    try {
      decodedToken = await adminAuth!.verifyIdToken(token);
    } catch (error) {
      return authFailureResponse(error);
    }

    const { name } = await req.json();
    const phone = decodedToken.phone_number || '';

    // Use the exact same sync logic as the website dashboard to handle:
    // 1. Phone number fallback matching (for manual admin creations)
    // 2. Generating FocusX Unique IDs
    // 3. Preventing duplicates
    const syncResult = await syncUserOnSignup(token, phone, name);
    if (syncResult.error) {
      return NextResponse.json({ error: syncResult.error }, { status: 400 });
    }

    const user = await prisma.user.findUnique({
      where: { authId: decodedToken.uid },
    });

    if (!user) {
      return NextResponse.json({ error: "Failed to fetch synced user" }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      id: user.id,
      name: user.name,
      profilePhotoUrl: user.profilePhotoUrl,
      role: user.role,
      uniqueId: user.uniqueId,
    });
  } catch (error) {
    console.error("Mobile profile create/update error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}

/** Trimmed string, '' → null (clears the field), anything else → undefined (field left as is). */
function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim().replace(/\s+/g, ' ');
  return trimmed ? trimmed.slice(0, max) : null;
}

/**
 * Guardian details and target exam. Only the keys present in the body change,
 * so a save from one screen never clears the other screen's fields.
 */
export async function PATCH(req: Request) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const token = authHeader.split('Bearer ')[1];
    let decodedToken;
    try {
      decodedToken = await adminAuth!.verifyIdToken(token);
    } catch (error) {
      return authFailureResponse(error);
    }

    const body = await req.json().catch(() => ({}));
    const data: { guardianName?: string | null; guardianContactNumber?: string | null; targetExam?: string | null } = {};

    if ('guardianName' in body) data.guardianName = optionalText(body.guardianName, 80);
    if ('targetExam' in body) data.targetExam = optionalText(body.targetExam, 60);
    if ('guardianContactNumber' in body) {
      const raw = optionalText(body.guardianContactNumber, 20);
      if (raw) {
        // Indian mobile number: keep the last 10 digits after dropping +91 / 0.
        const digits = raw.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
        if (!/^[6-9]\d{9}$/.test(digits)) {
          return NextResponse.json({ error: 'Enter a valid 10-digit mobile number for your guardian.' }, { status: 400 });
        }
        data.guardianContactNumber = `+91${digits}`;
      } else if (raw === null) {
        data.guardianContactNumber = null;
      }
    }
    for (const key of Object.keys(data) as (keyof typeof data)[]) {
      if (data[key] === undefined) delete data[key];
    }
    if (Object.keys(data).length === 0) {
      return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
    }

    const existing = await prisma.user.findUnique({ where: { authId: decodedToken.uid }, select: { id: true } });
    if (!existing) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const user = await prisma.user.update({
      where: { id: existing.id },
      data,
      select: { guardianName: true, guardianContactNumber: true, targetExam: true },
    });

    return NextResponse.json({ success: true, ...user });
  } catch (error) {
    console.error("Mobile profile patch error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
