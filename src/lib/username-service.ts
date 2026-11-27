import prisma from '@/lib/prisma';
import { validateUsername, generateCandidateUsernames } from '@/lib/username-validator';
import { markUsernameInBloom } from '@/lib/username-bloom';
import { Prisma } from '@prisma/client';
import { z } from 'zod';

/**
 * Username check and change, shared by the website (cookie session) and the
 * mobile app (Firebase token). Callers resolve the user id; the rules live here
 * once: format validation, uniqueness, suggestions, and at most two changes in
 * any rolling 14 days.
 */

const UsernameInput = z.object({ username: z.string().min(1, 'Username is required').max(100) });
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;

export type UsernameResult = { status: number; body: Record<string, unknown>; headers?: Record<string, string> };

export async function checkUsername(userId: string, rawUsername: string): Promise<UsernameResult> {
  const parsed = UsernameInput.safeParse({ username: rawUsername });
  if (!parsed.success) {
    return { status: 400, body: { valid: false, available: false, reason: parsed.error.issues[0]?.message || 'Invalid input' } };
  }

  const format = validateUsername(parsed.data.username);
  if (!format.valid) {
    return { status: 200, body: { valid: false, available: false, normalized: format.normalized, reason: format.reason } };
  }
  const normalized = format.normalized;

  const existing = await prisma.user.findUnique({ where: { username: normalized }, select: { id: true } });
  if (!existing || existing.id === userId) {
    return { status: 200, body: { valid: true, available: true, normalized } };
  }

  // Taken: offer free alternatives, verified in one query.
  const candidates = generateCandidateUsernames(normalized, 25);
  const taken = await prisma.user.findMany({ where: { username: { in: candidates } }, select: { username: true } });
  const takenSet = new Set(taken.map((u) => u.username));
  const suggestions = candidates.filter((c) => !takenSet.has(c) && c !== normalized).slice(0, 5);
  return { status: 200, body: { valid: true, available: false, normalized, reason: 'This username is already taken', suggestions } };
}

export async function updateUsername(userId: string, body: unknown): Promise<UsernameResult> {
  const parsed = UsernameInput.safeParse(body);
  if (!parsed.success) {
    return { status: 400, body: { error: parsed.error.issues[0]?.message || 'Invalid input' } };
  }
  const validation = validateUsername(parsed.data.username);
  if (!validation.valid) {
    return { status: 400, body: { error: validation.reason || 'Invalid username format' } };
  }
  const newUsername = validation.normalized;

  const currentUser = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, usernameConfirmed: true },
  });
  if (!currentUser) return { status: 404, body: { error: 'User not found' } };

  if (currentUser.username === newUsername && currentUser.usernameConfirmed) {
    return { status: 200, body: { success: true, username: newUsername, remainingChanges: 2, message: 'Username unchanged' } };
  }

  const now = new Date();
  const fourteenDaysAgo = new Date(now.getTime() - FOURTEEN_DAYS_MS);

  try {
    const result = await prisma.$transaction(async (tx) => {
      const recentLogs = await tx.usernameChangeLog.findMany({
        where: { userId, changedAt: { gt: fourteenDaysAgo } },
        orderBy: { changedAt: 'asc' },
      });
      if (recentLogs.length >= 2) {
        const nextAvailableAt = new Date(recentLogs[0].changedAt.getTime() + FOURTEEN_DAYS_MS);
        const daysLeft = Math.ceil((nextAvailableAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        // "|" separator: the ISO timestamp itself contains ":".
        throw new Error(`CHANGE_LIMIT_EXCEEDED|${nextAvailableAt.toISOString()}|${daysLeft}`);
      }
      const updatedUser = await tx.user.update({
        where: { id: userId },
        data: { username: newUsername, usernameConfirmed: true },
        select: { username: true },
      });
      await tx.usernameChangeLog.create({
        data: { userId, oldUsername: currentUser.username, newUsername, changedAt: now },
      });
      return { username: updatedUser.username, remainingChanges: Math.max(0, 2 - (recentLogs.length + 1)) };
    });

    markUsernameInBloom(result.username).catch(() => {});
    return { status: 200, body: { success: true, username: result.username, remainingChanges: result.remainingChanges } };
  } catch (txError: unknown) {
    if (txError instanceof Prisma.PrismaClientKnownRequestError && txError.code === 'P2002') {
      return { status: 409, body: { error: 'This username is already taken. Please choose another.', code: 'TAKEN' } };
    }
    if (txError instanceof Error && txError.message.startsWith('CHANGE_LIMIT_EXCEEDED|')) {
      const [, nextAvailableIso, daysLeft] = txError.message.split('|');
      return {
        status: 429,
        body: {
          error: `You can only change your username twice every 14 days. You can change it again in ${daysLeft} day(s).`,
          code: 'CHANGE_LIMIT_REACHED',
          nextAvailableAt: nextAvailableIso,
        },
      };
    }
    throw txError;
  }
}
