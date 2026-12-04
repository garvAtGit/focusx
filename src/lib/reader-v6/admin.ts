// Super-admin session check for the v6 reader admin routes. Deliberately NOT
// verifyAdminAuth(): that also accepts RELAY_API_KEY, which is shipped inside reader
// firmware, so anyone with a v5 reader could otherwise provision readers or push builds.
import { getSession } from "@/app/actions/auth-actions";

export async function requireSuperAdmin() {
  try {
    const s = await getSession();
    return s && s.role === "ADMIN" ? s : null;
  } catch {
    return null;
  }
}
