import { redirect } from "next/navigation";
import prisma from "@/lib/prisma";
import { getSession } from "@/app/actions/auth-actions";
import { OnboardingForm } from "./OnboardingForm";
import { promoteMeIfLibraryOwner } from "@/app/actions/onboarding-actions";

export const dynamic = "force-dynamic";

export default async function LibrarianOnboarding() {
  const session = await getSession();
  if (!session) redirect("/login?intent=partner");

  // Anyone who already has a library (self-made or added by an admin) goes straight in.
  const library = await prisma.library.findFirst({
    where: { librarianId: session.userId },
    select: { id: true },
  });
  if (library) {
    await promoteMeIfLibraryOwner();
    redirect("/dashboard");
  }

  return <OnboardingForm />;
}
