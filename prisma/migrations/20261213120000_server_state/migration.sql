-- Short-lived server state (login codes, sign-outs, push tokens, KYC in progress) that must
-- survive the Redis cache being full or down. Additive: nothing else changes.
CREATE TABLE "ServerState" (
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "hits" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServerState_pkey" PRIMARY KEY ("key")
);

CREATE INDEX "ServerState_expiresAt_idx" ON "ServerState"("expiresAt");

-- Server-only table: no Supabase API access.
ALTER TABLE "ServerState" ENABLE ROW LEVEL SECURITY;
