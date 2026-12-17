CREATE TABLE "WriteInPoll" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "question" TEXT NOT NULL DEFAULT '',
    "mode" TEXT NOT NULL DEFAULT 'time',
    "button" TEXT NOT NULL DEFAULT 'Add your answer',
    "color" TEXT NOT NULL DEFAULT '#f2b632',
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "oneEach" BOOLEAN NOT NULL DEFAULT true,
    "names" BOOLEAN NOT NULL DEFAULT true,
    "live" BOOLEAN NOT NULL DEFAULT true,
    "hideResults" BOOLEAN NOT NULL DEFAULT false,
    "top" INTEGER NOT NULL DEFAULT 10,
    "open" BOOLEAN NOT NULL DEFAULT true,
    "merges" JSONB NOT NULL DEFAULT '{}',
    "pingRoleIds" JSONB NOT NULL DEFAULT '[]',
    "pingAll" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WriteInPoll_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "WriteInVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "zone" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WriteInVote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WriteInPoll_guildId_createdAt_idx" ON "WriteInPoll"("guildId", "createdAt");
CREATE INDEX "WriteInVote_pollId_userId_idx" ON "WriteInVote"("pollId", "userId");

ALTER TABLE "WriteInVote" ADD CONSTRAINT "WriteInVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "WriteInPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;
