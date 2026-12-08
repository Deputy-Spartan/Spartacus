ALTER TABLE "RaidAlertConfig" ADD COLUMN "snooze" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "AlertSnooze" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "roleIds" JSONB NOT NULL DEFAULT '[]',
    "until" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "AlertSnooze_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "AlertSnooze_guildId_userId_key" ON "AlertSnooze"("guildId", "userId");
CREATE INDEX "AlertSnooze_until_idx" ON "AlertSnooze"("until");

CREATE TABLE "MemberToolsConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "splitOn" BOOLEAN NOT NULL DEFAULT true,
    "splitCut" INTEGER NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT '$',
    "saveOn" BOOLEAN NOT NULL DEFAULT true,
    "saveEmoji" TEXT NOT NULL DEFAULT '🔖',
    "findOn" BOOLEAN NOT NULL DEFAULT true,
    "findTitle" TEXT NOT NULL DEFAULT '🧭 What are you looking for?',
    "findTopics" JSONB NOT NULL DEFAULT '[]',
    "findChannelId" TEXT,
    "findMessageId" TEXT,
    CONSTRAINT "MemberToolsConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MemberToolsConfig_guildId_key" ON "MemberToolsConfig"("guildId");

CREATE TABLE "StaffNote" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "authorId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffNote_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "StaffNote_guildId_userId_idx" ON "StaffNote"("guildId", "userId");
CREATE INDEX "StaffNote_guildId_createdAt_idx" ON "StaffNote"("guildId", "createdAt");

CREATE TABLE "StaffToolsConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "inboxChannelId" TEXT,
    "inboxMessageId" TEXT,
    "inboxKinds" JSONB NOT NULL DEFAULT '["ticket","report","appeal","application","modmail","support"]',
    CONSTRAINT "StaffToolsConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffToolsConfig_guildId_key" ON "StaffToolsConfig"("guildId");

CREATE TABLE "StaffClaim" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "StaffClaim_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "StaffClaim_kind_itemId_key" ON "StaffClaim"("kind", "itemId");
CREATE INDEX "StaffClaim_guildId_idx" ON "StaffClaim"("guildId");