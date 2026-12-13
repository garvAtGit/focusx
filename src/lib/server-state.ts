import prisma from "@/lib/prisma";
import { Prisma } from "@prisma/client";

/**
 * Small key/value store in our own database, for state the site can't work without:
 * login codes, sign-outs, push tokens, KYC in progress. Redis is only a cache; when it is
 * full or down these must still work. Each call is one atomic statement.
 *
 * Every function throws when the database can't answer (or the table isn't there yet),
 * so callers can fall back to Redis.
 */

let pauseUntil = 0;

async function query<T>(sql: Prisma.Sql): Promise<T[]> {
  if (Date.now() < pauseUntil) throw new Error("ServerState is unavailable");
  try {
    return await prisma.$queryRaw<T[]>(sql);
  } catch (error) {
    // Don't ask again on every request while the table or database is missing.
    pauseUntil = Date.now() + 60_000;
    throw error;
  }
}

const until = (ttlSeconds: number) => new Date(Date.now() + ttlSeconds * 1000);

export async function stateSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  await query(Prisma.sql`
    INSERT INTO "ServerState" ("key", "value", "hits", "expiresAt") VALUES (${key}, ${value}, 0, ${until(ttlSeconds)})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "hits" = 0, "expiresAt" = EXCLUDED."expiresAt"
    RETURNING "key"`);
}

/** Sets the key only if it is free. False when someone already holds it. */
export async function stateAdd(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  const rows = await query(Prisma.sql`
    INSERT INTO "ServerState" ("key", "value", "hits", "expiresAt") VALUES (${key}, ${value}, 0, ${until(ttlSeconds)})
    ON CONFLICT ("key") DO UPDATE SET "value" = EXCLUDED."value", "hits" = 0, "expiresAt" = EXCLUDED."expiresAt"
    WHERE "ServerState"."expiresAt" <= ${new Date()}
    RETURNING "key"`);
  return rows.length === 1;
}

export async function stateGet(key: string): Promise<string | null> {
  return (await stateGetMany([key])).get(key) ?? null;
}

export async function stateGetMany(keys: string[]): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map();
  const rows = await query<{ key: string; value: string }>(Prisma.sql`
    SELECT "key", "value" FROM "ServerState" WHERE "key" IN (${Prisma.join(keys)}) AND "expiresAt" > ${new Date()}`);
  return new Map(rows.map((row) => [row.key, row.value]));
}

/** Reads the value and counts this read, in one step. */
export async function stateHit(key: string): Promise<{ value: string; hits: number } | null> {
  const rows = await query<{ value: string; hits: number }>(Prisma.sql`
    UPDATE "ServerState" SET "hits" = "hits" + 1 WHERE "key" = ${key} AND "expiresAt" > ${new Date()} RETURNING "value", "hits"`);
  return rows[0] ?? null;
}

/** True for exactly one caller, so it can also claim something single-use. */
export async function stateDelete(key: string): Promise<boolean> {
  return (await query(Prisma.sql`DELETE FROM "ServerState" WHERE "key" = ${key} RETURNING "key"`)).length === 1;
}

export async function stateCleanup(): Promise<number> {
  return (await query(Prisma.sql`DELETE FROM "ServerState" WHERE "expiresAt" <= ${new Date()} RETURNING "key"`)).length;
}
