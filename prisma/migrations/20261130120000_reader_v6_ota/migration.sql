-- AlterTable
ALTER TABLE "ReaderV6Credential" ADD COLUMN     "firmwareCode" INTEGER,
ADD COLUMN     "otaFailedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "otaFailedCode" INTEGER,
ADD COLUMN     "otaTargetCode" INTEGER;

-- CreateTable
CREATE TABLE "ReaderFirmwareRelease" (
    "versionCode" INTEGER NOT NULL,
    "version" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" BYTEA NOT NULL,
    "signature" BYTEA NOT NULL,
    "image" BYTEA NOT NULL,
    "notes" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "yankedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ReaderFirmwareRelease_pkey" PRIMARY KEY ("versionCode")
);

-- CreateIndex
CREATE INDEX "ReaderV6Credential_otaTargetCode_idx" ON "ReaderV6Credential"("otaTargetCode");

-- Range checks the application also enforces.
ALTER TABLE "ReaderFirmwareRelease" ADD CONSTRAINT "ReaderFirmwareRelease_code_range" CHECK ("versionCode" >= 1);
ALTER TABLE "ReaderFirmwareRelease" ADD CONSTRAINT "ReaderFirmwareRelease_size_range" CHECK ("size" BETWEEN 1 AND 3145728);
ALTER TABLE "ReaderFirmwareRelease" ADD CONSTRAINT "ReaderFirmwareRelease_hash_len" CHECK (octet_length("sha256") = 32 AND octet_length("signature") = 64 AND octet_length("image") = "size");

-- Server-only table.
ALTER TABLE "ReaderFirmwareRelease" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON "ReaderFirmwareRelease" FROM %I', r);
    END IF;
  END LOOP;
END $$;
