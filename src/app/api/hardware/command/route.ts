import { NextResponse } from 'next/server';
import crypto from 'crypto';
import prisma from '@/lib/prisma';
import { getSession } from '@/app/actions/auth-actions';
import { canAccessLibrary } from '@/lib/library-access';
import { hasPermission } from '@/lib/permissions';

/** Fields safe to return to the dashboard. Never the device secret. */
const SAFE_RELAY_FIELDS = {
  id: true,
  libraryId: true,
  status: true,
  pendingCommand: true,
  lastSeenAt: true,
  firmwareVersion: true,
} as const;

/**
 * Queues a command for a door reader. Called only from the signed-in admin
 * Machines page and the librarian Hardware page: admins may command any
 * reader, staff only readers in a library they can access. Firmware (OTA)
 * commands are admin-only.
 */
export async function POST(request: Request) {
  try {
    const session = await getSession();
    if (!session || !['ADMIN', 'LIBRARIAN', 'RECEPTIONIST'].includes(session.role)) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { id, command, args } = await request.json();

    if (!id || !command || typeof command !== 'string') {
      return NextResponse.json({ error: 'Missing id or command' }, { status: 400 });
    }

    const target = await prisma.relay.findUnique({ where: { id }, select: { id: true, libraryId: true } });
    if (!target) {
      return NextResponse.json({ error: 'Reader not found' }, { status: 404 });
    }
    if (!(await canAccessLibrary(session, target.libraryId)) || !(await hasPermission(session, target.libraryId, 'hardware.manage'))) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (command === 'OTA' && session.role !== 'ADMIN') {
      return NextResponse.json({ error: 'Firmware updates are admin-only' }, { status: 403 });
    }

    if (command === 'CLEAR') {
      const relay = await prisma.relay.update({
        where: { id },
        data: { pendingCommand: null },
        select: SAFE_RELAY_FIELDS,
      });
      return NextResponse.json({ success: true, message: 'Pending command cleared', relay });
    }

    const now = Date.now();
    const cmdId = `cmd_${now}_${crypto.randomBytes(3).toString('hex')}`;
    const expiresAt = now + 24 * 60 * 60 * 1000; // 24-hour expiration

    const structuredCommand = JSON.stringify({
      cmdId,
      action: command,
      status: "QUEUED",
      args: args || {},
      createdAt: now,
      expiresAt
    });

    const relay = await prisma.relay.update({
      where: { id },
      data: { pendingCommand: structuredCommand },
      select: SAFE_RELAY_FIELDS,
    });

    return NextResponse.json({
      success: true,
      cmdId,
      command: structuredCommand,
      relay
    });
  } catch (error) {
    console.error('Failed to queue hardware command:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
