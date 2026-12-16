ALTER TABLE "Project" ADD COLUMN "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "videoUrl" TEXT, ADD COLUMN "confirmedAt" TIMESTAMP(3);
ALTER TABLE "ProjectDocument" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'document',
  ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false, ADD COLUMN "content" BYTEA;
CREATE INDEX "ProjectDocument_projectId_kind_idx" ON "ProjectDocument" ("projectId","kind");
CREATE INDEX "Project_status_createdAt_id_idx" ON "Project" ("status","createdAt","id");
CREATE INDEX "Project_techStack_idx" ON "Project" USING GIN ("techStack");
