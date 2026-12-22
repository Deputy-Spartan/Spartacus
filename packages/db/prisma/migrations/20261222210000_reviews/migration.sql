-- Reviews: review buttons, and the review step after application decisions
ALTER TABLE "ApplicationType" ADD COLUMN "review" JSONB;
ALTER TABLE "LoggingConfig" ADD COLUMN "logReviews" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ReviewPanel" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'server',
    "name" TEXT NOT NULL,
    "emoji" TEXT NOT NULL DEFAULT '⭐',
    "questions" JSONB NOT NULL DEFAULT '[]',
    "forumId" TEXT,
    "tagStars" BOOLEAN NOT NULL DEFAULT true,
    "anon" BOOLEAN NOT NULL DEFAULT false,
    "replies" BOOLEAN NOT NULL DEFAULT true,
    "once" BOOLEAN NOT NULL DEFAULT true,
    "staffLog" BOOLEAN NOT NULL DEFAULT true,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "buttonLabel" TEXT NOT NULL DEFAULT 'Leave a review',
    "color" TEXT NOT NULL DEFAULT '#f2b33d',
    "channelId" TEXT,
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReviewPanel_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ReviewPanel_guildId_idx" ON "ReviewPanel"("guildId");

CREATE TABLE "Review" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "result" TEXT,
    "threadId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Review_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Review_guildId_createdAt_idx" ON "Review"("guildId", "createdAt");
CREATE INDEX "Review_source_sourceId_userId_idx" ON "Review"("source", "sourceId", "userId");