import { NextResponse } from "next/server";
import { logger } from "@/lib/logger";
import { KekMissingError, kekConfigured } from "./keys";
import { authenticateReader, type ReaderPrincipal } from "./service";

const NO_STORE = { "Cache-Control": "no-store" };

export function json(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...headers } });
}

/** 503 when the sealing key is missing: fail closed, never fall back to plaintext. */
export function kekGuard(): NextResponse | null {
  if (kekConfigured()) return null;
  logger.error("reader_v6.kek_missing", {});
  return json({ error: "Reader service not configured" }, 503);
}

export async function readerGuard(req: Request): Promise<{ principal: ReaderPrincipal } | { response: NextResponse }> {
  const k = kekGuard();
  if (k) return { response: k };
  const principal = await authenticateReader(req);
  if (!principal) return { response: json({ error: "Unauthorized" }, 401) };
  return { principal };
}

/** Logs without bodies or keys; answers a generic 500 (or 503 for a missing KEK). */
export function failure(event: string, err: unknown, meta: Record<string, unknown> = {}) {
  if (err instanceof KekMissingError) return json({ error: "Reader service not configured" }, 503);
  logger.error(event, { ...meta, message: err instanceof Error ? err.message : String(err) });
  return json({ error: "Internal error" }, 500);
}

/** Reads a JSON body with a size cap (hardware and app bodies here are small). */
export async function readJson(req: Request, maxBytes: number): Promise<unknown | undefined> {
  const len = Number(req.headers.get("content-length") ?? "0");
  if (len > maxBytes) return undefined;
  const text = await req.text();
  if (text.length > maxBytes) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
