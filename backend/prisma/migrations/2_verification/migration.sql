BEGIN;
-- CreateEnum
CREATE TYPE "CodePurpose" AS ENUM ('SIGNUP', 'RECOVERY');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "sessionVersion" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "verifiedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EmailChallenge" (
    "flowId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "purpose" "CodePurpose" NOT NULL,
    "digest" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "name" TEXT,
    "role" "UserRole",
    "passwordHash" TEXT,
    "userId" TEXT,
    "resetDigest" TEXT,

    CONSTRAINT "EmailChallenge_pkey" PRIMARY KEY ("flowId")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailChallenge_resetDigest_key" ON "EmailChallenge"("resetDigest");

-- CreateIndex
CREATE INDEX "EmailChallenge_expiresAt_idx" ON "EmailChallenge"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailChallenge_email_purpose_key" ON "EmailChallenge"("email", "purpose");

-- AddForeignKey
ALTER TABLE "EmailChallenge" ADD CONSTRAINT "EmailChallenge_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "User_casefold_email" ON "User" (lower(email));
COMMIT;
