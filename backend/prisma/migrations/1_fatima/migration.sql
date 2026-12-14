BEGIN;
-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "rejectionReason" TEXT;

-- AlterTable
ALTER TABLE "Challenge" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Comment" ADD COLUMN     "hidden" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Conversation" ADD COLUMN     "participantKey" TEXT,
ADD COLUMN     "projectId" TEXT;

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "commentId" TEXT,
ADD COLUMN     "resolvedAt" TIMESTAMP(3),
ADD COLUMN     "reviewerId" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Conversation_participantKey_key" ON "Conversation"("participantKey");

-- CreateIndex
CREATE INDEX "Conversation_projectId_idx" ON "Conversation"("projectId");

-- CreateIndex
CREATE INDEX "Report_commentId_idx" ON "Report"("commentId");

-- CreateIndex
CREATE INDEX "Report_projectId_idx" ON "Report"("projectId");

-- CreateIndex
CREATE INDEX "Report_challengeId_idx" ON "Report"("challengeId");

-- AddForeignKey
ALTER TABLE "Conversation" ADD CONSTRAINT "Conversation_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "Comment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Validate new writes without rewriting legacy records.
ALTER TABLE "Report" ADD CONSTRAINT "one_target"
CHECK (num_nonnulls("projectId", "challengeId", "commentId") = 1) NOT VALID;
CREATE UNIQUE INDEX "open_report_projectId" ON "Report" ("authorId", "projectId") WHERE status IN ('OPEN','REVIEWED') AND "projectId" IS NOT NULL;
CREATE UNIQUE INDEX "open_report_challengeId" ON "Report" ("authorId", "challengeId") WHERE status IN ('OPEN','REVIEWED') AND "challengeId" IS NOT NULL;
CREATE UNIQUE INDEX "open_report_commentId" ON "Report" ("authorId", "commentId") WHERE status IN ('OPEN','REVIEWED') AND "commentId" IS NOT NULL;
COMMIT;
