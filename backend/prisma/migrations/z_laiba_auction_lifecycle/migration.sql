-- Laiba: auction results, deal deadlines, winner reports, admin decisions and approved cancellations.
-- One transaction: either everything below is applied or nothing is.
BEGIN;

-- CreateEnum
CREATE TYPE "DealStatus" AS ENUM ('AWAITING_RESPONSE', 'IN_PROGRESS', 'DECLINED', 'DISPUTED', 'COMPLETED', 'FAILED', 'REOPENED');

-- CreateEnum
CREATE TYPE "WinnerReportReason" AS ENUM ('NO_RESPONSE', 'IGNORED_COMMUNICATION', 'REFUSED_TO_PROCEED', 'MISSED_COMPLETION', 'MISLEADING_INFORMATION', 'OTHER');

-- CreateEnum
CREATE TYPE "WinnerReportStatus" AS ENUM ('PENDING_REVIEW', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "AuctionActionType" AS ENUM ('REVIEW_STARTED', 'REPORT_REJECTED', 'WARNING', 'STRIKE', 'BIDDING_RESTRICTION', 'RESTRICTION_LIFTED', 'SUSPENSION_ESCALATED', 'PROJECT_REOPENED');

-- DropIndex
DROP INDEX "Auction_projectId_key";

-- AlterTable
ALTER TABLE "Auction" ADD COLUMN     "activeProjectId" TEXT,
ADD COLUMN     "finalBidCount" INTEGER,
ADD COLUMN     "finalizedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Bid" ADD COLUMN     "acknowledgedAt" TIMESTAMP(3),
ADD COLUMN     "policyVersion" VARCHAR(40);

-- CreateTable
CREATE TABLE "AuctionDeal" (
    "auctionId" TEXT NOT NULL,
    "winningBidId" TEXT NOT NULL,
    "winnerId" TEXT NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "status" "DealStatus" NOT NULL DEFAULT 'AWAITING_RESPONSE',
    "respondBy" TIMESTAMP(3) NOT NULL,
    "completeBy" TIMESTAMP(3) NOT NULL,
    "respondedAt" TIMESTAMP(3),
    "declineReason" VARCHAR(1000),
    "completedAt" TIMESTAMP(3),
    "responseOverdueAt" TIMESTAMP(3),
    "completionOverdueAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AuctionDeal_pkey" PRIMARY KEY ("auctionId")
);

-- CreateTable
CREATE TABLE "AuctionReport" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "openKey" TEXT,
    "reporterId" TEXT NOT NULL,
    "winnerId" TEXT NOT NULL,
    "reason" "WinnerReportReason" NOT NULL,
    "details" VARCHAR(2000) NOT NULL,
    "status" "WinnerReportStatus" NOT NULL DEFAULT 'PENDING_REVIEW',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "AuctionReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuctionAdminAction" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "adminId" TEXT NOT NULL,
    "action" "AuctionActionType" NOT NULL,
    "note" VARCHAR(1000) NOT NULL,
    "restrictedUntil" TIMESTAMP(3),
    "liftedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuctionAdminAction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuctionDeal_winningBidId_key" ON "AuctionDeal"("winningBidId");

-- CreateIndex
CREATE INDEX "AuctionDeal_winnerId_createdAt_idx" ON "AuctionDeal"("winnerId", "createdAt");

-- CreateIndex
CREATE INDEX "AuctionDeal_status_respondBy_idx" ON "AuctionDeal"("status", "respondBy");

-- CreateIndex
CREATE UNIQUE INDEX "AuctionReport_openKey_key" ON "AuctionReport"("openKey");

-- CreateIndex
CREATE INDEX "AuctionReport_status_createdAt_idx" ON "AuctionReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "AuctionReport_winnerId_status_idx" ON "AuctionReport"("winnerId", "status");

-- CreateIndex
CREATE INDEX "AuctionAdminAction_userId_restrictedUntil_idx" ON "AuctionAdminAction"("userId", "restrictedUntil");

-- CreateIndex
CREATE INDEX "AuctionAdminAction_reportId_createdAt_idx" ON "AuctionAdminAction"("reportId", "createdAt");

-- Backfill. Rows are only updated, never deleted, and no bid row is changed.
-- 1. Every existing auction keeps its project's single slot. Safe: "projectId" was unique until this migration.
UPDATE "Auction" SET "activeProjectId" = "projectId";
-- 2. Auctions already stored as ENDED ran under the old "interest only" terms. Close their record with the real bid
--    count, declare no winner (no "AuctionDeal" row is created), and free the project for a new auction.
UPDATE "Auction" a
SET "finalizedAt" = a."endsAt",
    "finalBidCount" = (SELECT count(*)::int FROM "Bid" b WHERE b."auctionId" = a.id),
    "activeProjectId" = NULL
WHERE a.status = 'ENDED';
-- "Bid"."acknowledgedAt" stays NULL for every existing bid: no commitment is invented for it.

-- CreateIndex
CREATE UNIQUE INDEX "Auction_activeProjectId_key" ON "Auction"("activeProjectId");

-- CreateIndex
CREATE INDEX "Auction_projectId_createdAt_idx" ON "Auction"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "Auction_status_endsAt_idx" ON "Auction"("status", "endsAt");

-- AddForeignKey
ALTER TABLE "Auction" ADD CONSTRAINT "Auction_activeProjectId_fkey" FOREIGN KEY ("activeProjectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionDeal" ADD CONSTRAINT "AuctionDeal_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "Auction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionDeal" ADD CONSTRAINT "AuctionDeal_winningBidId_fkey" FOREIGN KEY ("winningBidId") REFERENCES "Bid"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionDeal" ADD CONSTRAINT "AuctionDeal_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionReport" ADD CONSTRAINT "AuctionReport_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "AuctionDeal"("auctionId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionReport" ADD CONSTRAINT "AuctionReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionReport" ADD CONSTRAINT "AuctionReport_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionAdminAction" ADD CONSTRAINT "AuctionAdminAction_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "AuctionReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionAdminAction" ADD CONSTRAINT "AuctionAdminAction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionAdminAction" ADD CONSTRAINT "AuctionAdminAction_adminId_fkey" FOREIGN KEY ("adminId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- The slot can only ever hold the auction's own project.
ALTER TABLE "Auction" ADD CONSTRAINT "Auction_activeProjectId_check" CHECK ("activeProjectId" IS NULL OR "activeProjectId" = "projectId");

-- CreateEnum
CREATE TYPE "CancellationStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');

-- CreateTable
CREATE TABLE "AuctionCancellation" (
    "id" TEXT NOT NULL,
    "auctionId" TEXT NOT NULL,
    "openKey" TEXT,
    "requestedById" TEXT NOT NULL,
    "reason" VARCHAR(1000) NOT NULL,
    "status" "CancellationStatus" NOT NULL DEFAULT 'PENDING',
    "reviewerId" TEXT,
    "note" VARCHAR(1000),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "AuctionCancellation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AuctionCancellation_openKey_key" ON "AuctionCancellation"("openKey");

-- CreateIndex
CREATE INDEX "AuctionCancellation_auctionId_createdAt_idx" ON "AuctionCancellation"("auctionId", "createdAt");

-- CreateIndex
CREATE INDEX "AuctionCancellation_status_createdAt_idx" ON "AuctionCancellation"("status", "createdAt");

-- AddForeignKey
ALTER TABLE "AuctionCancellation" ADD CONSTRAINT "AuctionCancellation_auctionId_fkey" FOREIGN KEY ("auctionId") REFERENCES "Auction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionCancellation" ADD CONSTRAINT "AuctionCancellation_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuctionCancellation" ADD CONSTRAINT "AuctionCancellation_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
