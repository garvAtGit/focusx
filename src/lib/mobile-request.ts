import { NextResponse } from "next/server"
import { adminAuth } from "@/lib/firebase/firebaseAdmin"
import { getApps } from "firebase-admin/app"
import { getAppCheck } from "firebase-admin/app-check"

/**
 * Shared plumbing for /api/mobile/* routes:
 *  - token verification that tells "your login is bad" (401) apart from
 *    "our auth provider is having a moment" (503), so the app retries the
 *    second kind instead of treating it as a logout;
 *  - per-request timing exposed as a Server-Timing header plus a request id,
 *    so slow requests can be traced stage by stage.
 */

/** Firebase error codes that mean the credential itself is unusable. */
const CREDENTIAL_ERRORS = new Set([
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/invalid-id-token",
  "auth/argument-error",
  "auth/user-disabled",
  "auth/user-not-found",
])

export function isCredentialError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === "string" && (CREDENTIAL_ERRORS.has(code) || code.startsWith("auth/invalid"))
}

/** 401 for bad credentials, 503 (retryable) for anything else. */
export function authFailureResponse(error: unknown) {
  if (isCredentialError(error)) {
    return NextResponse.json({ error: "Invalid token" }, { status: 401 })
  }
  console.error("[mobile-auth] Token verification unavailable:", error)
  return NextResponse.json(
    { error: "Sign-in check is temporarily unavailable. Please try again.", code: "AUTH_UNAVAILABLE" },
    { status: 503, headers: { "Retry-After": "2" } },
  )
}

export type VerifiedMobileUser = { uid: string }

/**
 * Verify the Bearer token. Revocation checks cost an extra network round trip
 * to Firebase, so only money-moving or account-changing routes should ask for it.
 */
export async function verifyMobileToken(
  req: Request,
  options: { checkRevoked?: boolean } = {},
): Promise<{ ok: true; user: VerifiedMobileUser } | { ok: false; response: NextResponse }> {
  const header = req.headers.get("authorization")
  if (!header?.startsWith("Bearer ")) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  }
  const token = header.slice(7).trim()
  if (!token || !adminAuth) {
    return { ok: false, response: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) }
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token, options.checkRevoked === true)
    const appCheck = await checkAppCheck(req)
    if (!appCheck.ok) return { ok: false, response: appCheck.response }
    return { ok: true, user: { uid: decoded.uid } }
  } catch (error) {
    return { ok: false, response: authFailureResponse(error) }
  }
}

/**
 * App Check (Play Integrity): proves a request comes from the genuine FocusX
 * app. Monitor mode by default (verify and log). Set APP_CHECK_ENFORCE=true
 * once Play Integrity is enabled in the Firebase console and most installs
 * run a build that sends the X-Firebase-AppCheck header.
 */
const enforceAppCheck = process.env.APP_CHECK_ENFORCE === "true"

async function checkAppCheck(req: Request): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const header = req.headers.get("x-firebase-appcheck")
  if (!header) {
    if (!enforceAppCheck) return { ok: true }
    return { ok: false, response: NextResponse.json({ error: "Please update FocusX.", code: "APP_CHECK_REQUIRED" }, { status: 401 }) }
  }
  try {
    if (!getApps().length) return { ok: true }
    await getAppCheck().verifyToken(header)
    return { ok: true }
  } catch (error) {
    console.warn("[mobile-auth] App Check token rejected:", (error as Error)?.message)
    if (!enforceAppCheck) return { ok: true }
    return { ok: false, response: NextResponse.json({ error: "Please update FocusX.", code: "APP_CHECK_INVALID" }, { status: 401 }) }
  }
}

/** Collects stage timings for one request. */
export function createRequestTimer(req: Request) {
  const started = performance.now()
  let last = started
  const marks: string[] = []
  const requestId = req.headers.get("x-request-id")?.slice(0, 64) || crypto.randomUUID()
  return {
    requestId,
    /** Record the time since the previous mark under `name`. */
    mark(name: string) {
      const now = performance.now()
      marks.push(`${name};dur=${(now - last).toFixed(1)}`)
      last = now
    },
    /** Attach Server-Timing and X-Request-Id to a response. */
    apply<T extends Response>(response: T): T {
      const total = performance.now() - started
      response.headers.set("Server-Timing", [...marks, `total;dur=${total.toFixed(1)}`].join(", "))
      response.headers.set("X-Request-Id", requestId)
      if (total > 1500) console.warn(`[mobile-api] slow request ${requestId} ${total.toFixed(0)}ms`, marks.join(", "))
      return response
    },
  }
}
