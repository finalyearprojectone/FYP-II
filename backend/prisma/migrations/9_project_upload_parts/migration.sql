CREATE TABLE "ProjectUploadPart" (
  "ownerId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "slot" INTEGER NOT NULL CHECK ("slot" BETWEEN 0 AND 6),
  "uploadId" TEXT NOT NULL,
  "content" BYTEA NOT NULL CHECK (octet_length("content") BETWEEN 1 AND 3145728),
  "expiresAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("ownerId", "slot")
);
CREATE INDEX "ProjectUploadPart_expiresAt_idx" ON "ProjectUploadPart"("expiresAt");
