-- Optional exam the student is preparing for (shown in the mobile profile).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "targetExam" TEXT;
