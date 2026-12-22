-- Copies of messages so edit/delete logs survive restarts
CREATE TABLE "SavedMessage" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "authorName" TEXT NOT NULL,
    "authorAvatar" TEXT,
    "authorBot" BOOLEAN NOT NULL DEFAULT false,
    "content" TEXT NOT NULL DEFAULT '',
    "attachments" JSONB NOT NULL DEFAULT '[]',
    "embedCount" INTEGER NOT NULL DEFAULT 0,
    "embedTitle" TEXT,
    "replyTo" TEXT,
    "sentAt" TIMESTAMP(3) NOT NULL,
    "editedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "SavedMessage_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "SavedMessage_sentAt_idx" ON "SavedMessage"("sentAt");

-- Temp voice channels: keep their name and what happened for the log
ALTER TABLE "TempChannelInstance" ADD COLUMN "name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "TempChannelInstance" ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "TempChannelInstance" ADD COLUMN "memberIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "TempChannelInstance" ADD COLUMN "peakMembers" INTEGER NOT NULL DEFAULT 0;
