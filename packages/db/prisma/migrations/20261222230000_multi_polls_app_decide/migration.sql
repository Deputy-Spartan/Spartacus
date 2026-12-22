-- Applications: who decides, trial calls, reasons
ALTER TABLE "ApplicationType" ADD COLUMN "decide" JSONB;
ALTER TABLE "Application" ADD COLUMN "calls" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "Application" ADD COLUMN "reason" TEXT;

-- Multi-part Polls
CREATE TABLE "MultiPoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "title" TEXT NOT NULL,
    "intro" TEXT NOT NULL DEFAULT '',
    "color" TEXT NOT NULL DEFAULT '#f2b33d',
    "parts" JSONB NOT NULL DEFAULT '[]',
    "results" TEXT NOT NULL DEFAULT 'live',
    "change" BOOLEAN NOT NULL DEFAULT true,
    "names" BOOLEAN NOT NULL DEFAULT true,
    "pingRoleIds" JSONB NOT NULL DEFAULT '[]',
    "open" BOOLEAN NOT NULL DEFAULT true,
    "closesAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MultiPoll_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MultiPoll_guildId_idx" ON "MultiPoll"("guildId");
CREATE INDEX "MultiPoll_open_closesAt_idx" ON "MultiPoll"("open", "closesAt");

CREATE TABLE "MultiPollVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "answers" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "MultiPollVote_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MultiPollVote_pollId_userId_key" ON "MultiPollVote"("pollId", "userId");
ALTER TABLE "MultiPollVote" ADD CONSTRAINT "MultiPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "MultiPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;