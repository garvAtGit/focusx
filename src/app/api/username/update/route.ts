import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/app/actions/auth-actions';
import { updateUsername } from '@/lib/username-service';

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const body = await request.json().catch(() => ({}));
    const result = await updateUsername(session.userId, body);
    return NextResponse.json(result.body, { status: result.status, headers: result.headers });
  } catch (error) {
    console.error('Username update error:', error);
    return NextResponse.json({ error: 'Failed to update username' }, { status: 500 });
  }
}
