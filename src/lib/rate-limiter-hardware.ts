import { LocalLimit } from "@/lib/local-limit";

export interface HardwareRateLimitResult {
  success: boolean;
  limit: number;
  remaining: number;
  resetMs: number;
}

const limits = new Map<string, LocalLimit>();

/**
 * Stops a looping or misconfigured door controller from flooding the API.
 * Counted in memory: readers call all day, and this alone cost four Redis commands per call.
 */
export async function checkHardwareRateLimit(
  identifier: string,
  maxRequests = 12,
  windowMs = 5000
): Promise<HardwareRateLimitResult> {
  const kind = `${maxRequests}/${windowMs}`;
  let limit = limits.get(kind);
  if (!limit) limits.set(kind, (limit = new LocalLimit(maxRequests, windowMs)));
  const { success, remaining } = limit.check(identifier);
  return { success, limit: maxRequests, remaining, resetMs: windowMs };
}
