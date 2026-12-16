-- CreateTable
CREATE TABLE "ButtonPoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "question" TEXT NOT NULL,
    "options" TEXT[],
    "kind" TEXT NOT NULL DEFAULT 'single',
    "anonymous" BOOLEAN NOT NULL DEFAULT false,
    "voterRoleIds" TEXT[],
    "phase" TEXT NOT NULL DEFAULT 'voting',
    "suggestUntil" TIMESTAMP(3),
    "endsAt" TIMESTAMP(3),
    "closed" BOOLEAN NOT NULL DEFAULT false,
    "closedAt" TIMESTAMP(3),
    "onWin" JSONB,
    "outcome" TEXT,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ButtonPoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ButtonPollVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "voter" TEXT NOT NULL,
    "choices" INTEGER[],
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ButtonPollVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ButtonPoll_guildId_createdAt_idx" ON "ButtonPoll"("guildId", "createdAt");

-- CreateIndex
CREATE INDEX "ButtonPoll_closed_endsAt_idx" ON "ButtonPoll"("closed", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "ButtonPollVote_pollId_voter_key" ON "ButtonPollVote"("pollId", "voter");

-- AddForeignKey
ALTER TABLE "ButtonPollVote" ADD CONSTRAINT "ButtonPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "ButtonPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;