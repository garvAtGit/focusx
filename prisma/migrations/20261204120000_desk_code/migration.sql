-- CreateTable
CREATE TABLE "LibraryDeskCode" (
    "libraryId" TEXT NOT NULL,
    "codeKeySealed" BYTEA NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LibraryDeskCode_pkey" PRIMARY KEY ("libraryId")
);

-- AddForeignKey
ALTER TABLE "LibraryDeskCode" ADD CONSTRAINT "LibraryDeskCode_libraryId_fkey" FOREIGN KEY ("libraryId") REFERENCES "Library"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Server-only table: no Supabase API access.
ALTER TABLE "LibraryDeskCode" ENABLE ROW LEVEL SECURITY;
