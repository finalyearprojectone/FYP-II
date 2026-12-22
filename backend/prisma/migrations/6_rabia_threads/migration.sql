ALTER TABLE "Comment" ADD COLUMN "ancestorHidden" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "Comment_parentId_idx" ON "Comment" ("parentId");

-- Keep a moderator's direct action separate from visibility inherited from a parent.
WITH RECURSIVE restricted AS (
  SELECT id FROM "Comment" WHERE hidden
  UNION
  SELECT c.id FROM "Comment" c JOIN restricted r ON c."parentId" = r.id
)
UPDATE "Comment" SET "ancestorHidden" = true WHERE "parentId" IN (SELECT id FROM restricted);

CREATE TABLE "CommentVote" (
  "commentId" TEXT NOT NULL REFERENCES "Comment"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("commentId", "userId")
);
CREATE INDEX "CommentVote_userId_idx" ON "CommentVote" ("userId");
