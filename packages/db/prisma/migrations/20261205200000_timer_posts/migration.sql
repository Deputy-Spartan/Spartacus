CREATE TABLE "TimerPost" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "ping" TEXT,
    "style" TEXT NOT NULL DEFAULT 'embed',
    "title" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '#4a95ff',
    "bigClock" BOOLEAN NOT NULL DEFAULT true,
    "endOn" BOOLEAN NOT NULL DEFAULT true,
    "endMessage" TEXT NOT NULL DEFAULT '',
    "rePing" BOOLEAN NOT NULL DEFAULT false,
    "deleteWhenDone" BOOLEAN NOT NULL DEFAULT false,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'running',
    "lastClock" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TimerPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TimerPost_status_endsAt_idx" ON "TimerPost"("status", "endsAt");
CREATE INDEX "TimerPost_guildId_createdAt_idx" ON "TimerPost"("guildId", "createdAt");