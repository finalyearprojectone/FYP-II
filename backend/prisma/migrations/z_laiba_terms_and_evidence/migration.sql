-- Laiba: the seller's terms acceptance and evidence images for winner reports.
-- Only adds two nullable columns and one table. No existing row is changed or removed.
BEGIN;

-- AlterTable
ALTER TABLE "Auction" ADD COLUMN     "termsAcceptedAt" TIMESTAMP(3),
ADD COLUMN     "termsVersion" VARCHAR(40);

-- CreateTable
CREATE TABLE "AuctionReportEvidence" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "content" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuctionReportEvidence_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AuctionReportEvidence_reportId_idx" ON "AuctionReportEvidence"("reportId");

-- AddForeignKey
ALTER TABLE "AuctionReportEvidence" ADD CONSTRAINT "AuctionReportEvidence_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "AuctionReport"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

COMMIT;
