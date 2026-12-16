-- Server Guard: alt alerts, scam links, name cleanup, shared bans, temp bans, inactive cleanup.
CREATE TABLE "ServerGuardConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "staffChannelId" TEXT,
    "altAlerts" BOOLEAN NOT NULL DEFAULT false,
    "scamBlock" BOOLEAN NOT NULL DEFAULT false,
    "scamTimeoutMinutes" INTEGER NOT NULL DEFAULT 60,
    "nameCleanup" BOOLEAN NOT NULL DEFAULT false,
    "nameFixSymbols" BOOLEAN NOT NULL DEFAULT true,
    "nameFixFancy" BOOLEAN NOT NULL DEFAULT true,
    "nameBlockedWords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sharedBanGuildIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "shareUnbans" BOOLEAN NOT NULL DEFAULT false,
    "staffBoardChannelId" TEXT,
    "staffBoardLastPost" TIMESTAMP(3),
    "inactiveExemptRoleIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    CONSTRAINT "ServerGuardConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ServerGuardConfig_guildId_key" ON "ServerGuardConfig"("guildId");

CREATE TABLE "TempBan" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "moderatorId" TEXT NOT NULL,
    "reason" TEXT,
    "until" TIMESTAMP(3) NOT NULL,
    "dmInvite" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TempBan_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "TempBan_guildId_userId_key" ON "TempBan"("guildId", "userId");
CREATE INDEX "TempBan_until_idx" ON "TempBan"("until");

CREATE TABLE "MemberActivity" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MemberActivity_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MemberActivity_guildId_userId_key" ON "MemberActivity"("guildId", "userId");
CREATE INDEX "MemberActivity_guildId_lastSeenAt_idx" ON "MemberActivity"("guildId", "lastSeenAt");

CREATE TABLE "InactiveSweep" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userIds" TEXT[],
    "days" INTEGER NOT NULL,
    "startedBy" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removeAt" TIMESTAMP(3) NOT NULL,
    "done" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "InactiveSweep_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "InactiveSweep_done_removeAt_idx" ON "InactiveSweep"("done", "removeAt");
