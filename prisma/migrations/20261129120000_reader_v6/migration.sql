-- FocusX reader v6 (focusx-reader-v6/SERVER_CHANGES.md). Additive only: new tables, no
-- change to existing ones. All five are server-only and hold key material, so RLS is
-- on with no policies (Supabase anon/authenticated roles see nothing; Prisma, as
-- table owner, is unaffected).
-- CreateTable
CREATE TABLE "ReaderV6Credential" (
    "relayId" TEXT NOT NULL,
    "libraryId" TEXT NOT NULL,
    "apiTokenHash" BYTEA NOT NULL,
    "codeKeySealed" BYTEA NOT NULL,
    "syncKeySealed" BYTEA NOT NULL,
    "flags" INTEGER NOT NULL DEFAULT 7,
    "rssiMin" INTEGER NOT NULL DEFAULT -90,
    "epoch" INTEGER NOT NULL DEFAULT 1,
    "ackSeq" BIGINT NOT NULL DEFAULT 0,
    "lastHeartbeatAt" TIMESTAMPTZ(3),
    "lastHeartbeat" JSONB,
    "firmware" TEXT,
    "provisionedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReaderV6Credential_pkey" PRIMARY KEY ("relayId")
);

-- CreateTable
CREATE TABLE "ReaderMemberCredential" (
    "userId" TEXT NOT NULL,
    "memberNumber" SERIAL NOT NULL,
    "keySealed" BYTEA NOT NULL,
    "keyVersion" INTEGER NOT NULL DEFAULT 1,
    "issuedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReaderMemberCredential_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "ReaderJournalEntry" (
    "id" TEXT NOT NULL,
    "relayId" TEXT NOT NULL,
    "epoch" INTEGER NOT NULL,
    "seq" BIGINT NOT NULL,
    "result" INTEGER NOT NULL,
    "method" INTEGER NOT NULL,
    "memberNumber" INTEGER NOT NULL,
    "phoneTime" BIGINT NOT NULL,
    "readerTime" BIGINT NOT NULL,
    "clockTrusted" BOOLEAN NOT NULL,
    "rssi" INTEGER NOT NULL,
    "receivedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attendanceOutcome" TEXT,
    "processedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReaderJournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorCodeFailure" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "relayId" TEXT NOT NULL,
    "at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DoorCodeFailure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorCodeClaim" (
    "userId" TEXT NOT NULL,
    "relayId" TEXT NOT NULL,
    "step" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoorCodeClaim_pkey" PRIMARY KEY ("userId","relayId","step")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReaderV6Credential_apiTokenHash_key" ON "ReaderV6Credential"("apiTokenHash");

-- CreateIndex
CREATE INDEX "ReaderV6Credential_libraryId_idx" ON "ReaderV6Credential"("libraryId");

-- CreateIndex
CREATE UNIQUE INDEX "ReaderMemberCredential_memberNumber_key" ON "ReaderMemberCredential"("memberNumber");

-- CreateIndex
CREATE INDEX "ReaderJournalEntry_relayId_attendanceOutcome_idx" ON "ReaderJournalEntry"("relayId", "attendanceOutcome");

-- CreateIndex
CREATE INDEX "ReaderJournalEntry_memberNumber_receivedAt_idx" ON "ReaderJournalEntry"("memberNumber", "receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ReaderJournalEntry_relayId_epoch_seq_key" ON "ReaderJournalEntry"("relayId", "epoch", "seq");

-- CreateIndex
CREATE INDEX "DoorCodeFailure_userId_at_idx" ON "DoorCodeFailure"("userId", "at");

-- CreateIndex
CREATE INDEX "DoorCodeClaim_createdAt_idx" ON "DoorCodeClaim"("createdAt");

-- AddForeignKey
ALTER TABLE "ReaderV6Credential" ADD CONSTRAINT "ReaderV6Credential_relayId_fkey" FOREIGN KEY ("relayId") REFERENCES "Relay"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReaderMemberCredential" ADD CONSTRAINT "ReaderMemberCredential_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReaderJournalEntry" ADD CONSTRAINT "ReaderJournalEntry_relayId_fkey" FOREIGN KEY ("relayId") REFERENCES "Relay"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Range checks the application also enforces.
ALTER TABLE "ReaderMemberCredential" ADD CONSTRAINT "ReaderMemberCredential_memberNumber_range" CHECK ("memberNumber" BETWEEN 1 AND 16777215);
ALTER TABLE "ReaderJournalEntry" ADD CONSTRAINT "ReaderJournalEntry_seq_range" CHECK ("seq" BETWEEN 1 AND 4294967295);
ALTER TABLE "ReaderV6Credential" ADD CONSTRAINT "ReaderV6Credential_flags_range" CHECK ("flags" BETWEEN 0 AND 7);
ALTER TABLE "ReaderV6Credential" ADD CONSTRAINT "ReaderV6Credential_rssi_range" CHECK ("rssiMin" BETWEEN -127 AND 0);

-- Server-only tables.
ALTER TABLE "ReaderV6Credential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReaderMemberCredential" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ReaderJournalEntry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DoorCodeFailure" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DoorCodeClaim" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON "ReaderV6Credential", "ReaderMemberCredential", "ReaderJournalEntry", "DoorCodeFailure", "DoorCodeClaim" FROM %I', r);
      EXECUTE format('REVOKE ALL ON SEQUENCE "ReaderMemberCredential_memberNumber_seq" FROM %I', r);
    END IF;
  END LOOP;
END $$;
