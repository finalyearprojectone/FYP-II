CREATE TABLE "VoiceClip" (
  "messageId" TEXT PRIMARY KEY REFERENCES "Message"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "pcm" BYTEA NOT NULL CHECK (octet_length("pcm") BETWEEN 2 AND 1920000 AND octet_length("pcm") % 2 = 0)
);
CREATE TABLE "Notification" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "title" TEXT NOT NULL,
  "href" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "readAt" TIMESTAMP(3)
);
CREATE INDEX "Notification_userId_createdAt_idx" ON "Notification"("userId","createdAt");
CREATE INDEX "Notification_userId_readAt_idx" ON "Notification"("userId","readAt");
