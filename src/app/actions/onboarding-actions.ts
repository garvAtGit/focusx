'use server'

import prisma from "@/lib/prisma"
import { getSession, forgetMySessionCache } from "./auth-actions"
import { redirect } from "next/navigation"
import * as Sentry from "@sentry/nextjs"
import { amenitiesFromForm } from "@/lib/library-amenities"

export type OnboardingState = { error: string | null };

/**
 * Quick onboarding: only the library name (and optional amenities) are needed.
 * Address, seats, payments and KYC can be filled in later from Settings.
 * Errors come back as state instead of being thrown, so the page never crashes.
 */
export async function completeOnboarding(_prev: OnboardingState, formData: FormData): Promise<OnboardingState> {
  const session = await getSession();
  if (!session) redirect("/login?intent=partner");

  const name = String(formData.get("name") ?? "").trim().slice(0, 120);
  if (!name) return { error: "Please enter your library's name." };
  const facilities = amenitiesFromForm(formData);

  try {
    // Atomic check-and-create so a double click can't make two libraries.
    await prisma.$transaction(async (tx) => {
      const existing = await tx.library.findFirst({
        where: { librarianId: session.userId },
        select: { id: true },
      });
      if (existing) return;
      await tx.library.create({
        data: {
          librarianId: session.userId,
          name,
          facilities,
          address: "",
          photos: [],
        },
      });
    }, { isolationLevel: 'Serializable' });
  } catch (err) {
    // A concurrent submit can lose the serializable race; if a library now exists, carry on.
    const exists = await prisma.library.findFirst({ where: { librarianId: session.userId }, select: { id: true } }).catch(() => null);
    if (!exists) {
      Sentry.captureException(err, { tags: { feature: "onboarding" } });
      return { error: "Could not create your library. Please try again." };
    }
  }

  // The dashboard and most library actions check for the LIBRARIAN role, so the owner
  // becomes a librarian right away (see promoteMeIfLibraryOwner).
  await promoteMeIfLibraryOwner();

  redirect("/dashboard");
}

/**
 * If the signed-in user owns a library but still has the STUDENT role, makes them a
 * LIBRARIAN. Everything stays scoped to libraries they own, and KYC approval still
 * controls public listing and payouts. Only ever affects the caller. Never throws.
 */
export async function promoteMeIfLibraryOwner(): Promise<boolean> {
  try {
    const session = await getSession();
    if (!session || session.role !== 'STUDENT') return false;
    const owned = await prisma.library.findFirst({ where: { librarianId: session.userId }, select: { id: true } });
    if (!owned) return false;
    await prisma.user.update({ where: { id: session.userId }, data: { role: 'LIBRARIAN' } });
    await forgetMySessionCache();
    return true;
  } catch (err) {
    Sentry.captureException(err, { tags: { feature: "onboarding-role" } });
    return false;
  }
}
