import prisma from '@/lib/prisma';

type AccessSession = { userId: string; role: string; employerLibraryId?: string | null } | null | undefined;

/** Library IDs a librarian or staff member may act on: owned, employer, or active staff membership. */
export async function authorizedLibraryIds(userId: string, employerLibraryId?: string | null): Promise<string[]> {
  const libraries = await prisma.library.findMany({
    where: {
      OR: [
        { librarianId: userId },
        ...(employerLibraryId ? [{ id: employerLibraryId }] : []),
        { staffMemberships: { some: { userId, status: 'ACTIVE' } } },
      ],
    },
    select: { id: true },
  });
  return libraries.map((l) => l.id);
}

/** True when the session may act on this library (admins may act on any). */
export async function canAccessLibrary(session: AccessSession, libraryId: string | null | undefined): Promise<boolean> {
  if (!session || !libraryId) return false;
  if (session.role === 'ADMIN') return true;
  if (session.role !== 'LIBRARIAN' && session.role !== 'RECEPTIONIST') return false;
  const ids = await authorizedLibraryIds(session.userId, session.employerLibraryId ?? null);
  return ids.includes(libraryId);
}
