import { adminAuth } from "@/lib/firebase/firebaseAdmin"
import prisma from "@/lib/prisma"
import { isCredentialError } from "@/lib/mobile-request"

export type MobileAuthResult = {
  userId: string
  role: string
  employerLibraryId: string | null
}

/**
 * Extracts and verifies Firebase identity from the standard
 * Authorization: Bearer <Firebase ID Token> header.
 *
 * Returns the canonical User record mapped from Firebase UID,
 * or null if authentication fails.
 *
 * This is the single auth entry-point for all /api/mobile/* routes.
 * No token in JSON body. No cookie session fallback.
 */
export async function authenticateMobileRequest(
  req: Request,
  options: { checkRevoked?: boolean } = {},
): Promise<MobileAuthResult | null> {
  const authHeader = req.headers.get("authorization")
  if (!authHeader?.startsWith("Bearer ")) return null

  const idToken = authHeader.slice(7).trim()
  if (!idToken || !adminAuth) return null

  try {
    // Revocation checks add a round trip to Firebase; reserve them for money-moving routes.
    const decoded = await adminAuth.verifyIdToken(idToken, options.checkRevoked === true)
    const user = await prisma.user.findUnique({
      where: { authId: decoded.uid },
      select: { id: true, role: true, employerLibraryId: true },
    })
    if (!user) return null

    return {
      userId: user.id,
      role: user.role,
      employerLibraryId: user.employerLibraryId,
    }
  } catch (error) {
    // A bad credential is "not signed in". Anything else (Firebase or database
    // outage) is rethrown so the route answers 5xx and the app retries,
    // instead of a misleading 401.
    if (isCredentialError(error)) return null
    console.error("[mobile-auth] Authentication infrastructure error:", error)
    throw error
  }
}
