// POST -> { memberNumber, memberKey (base64url), keyVersion }
// The app calls this once per install and stores the key in secure storage.
// Every call issues a new key; the previous one stops working at each reader's next
// member sync. The key is never shown again and never logged.
import { authenticateMobileRequest } from "@/lib/mobile-auth";
import { issueMemberKey, MemberNumbersExhaustedError } from "@/lib/reader-v6/service";
import { failure, json, kekGuard } from "@/lib/reader-v6/http";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const k = kekGuard();
  if (k) return k;
  let auth;
  try {
    auth = await authenticateMobileRequest(req);
  } catch (err) {
    return failure("reader_v6.key_auth_failed", err);
  }
  if (!auth) return json({ error: "Unauthorized" }, 401);
  try {
    const issued = await issueMemberKey(auth.userId);
    logger.info("reader_v6.member_key_issued", { userId: auth.userId, keyVersion: issued.keyVersion });
    const body = { memberNumber: issued.memberNumber, memberKey: issued.memberKey.toString("base64url"), keyVersion: issued.keyVersion };
    issued.memberKey.fill(0);
    return json(body);
  } catch (err) {
    if (err instanceof MemberNumbersExhaustedError) {
      logger.error("reader_v6.member_numbers_exhausted", {});
      return json({ error: "Member numbers exhausted" }, 503);
    }
    return failure("reader_v6.key_issue_failed", err, { userId: auth.userId });
  }
}
