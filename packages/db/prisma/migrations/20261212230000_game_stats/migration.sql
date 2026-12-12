-- Game Stats on profile cards: members log their own stats in Discord

CREATE TYPE "ProfileGameType" AS ENUM ('FPS', 'RP', 'SURVIVAL');
CREATE TYPE "PlayerStatLogKind" AS ENUM ('MATCH', 'PRISON', 'ACHIEVEMENT', 'SCREENSHOT', 'QUICK');
CREATE TYPE "PlayerStatLogStatus" AS ENUM ('APPROVED', 'PENDING', 'DENIED');

CREATE TABLE "GameStatsSettings" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "approvePrison" BOOLEAN NOT NULL DEFAULT true,
    "approvalChannelId" TEXT,
    "proofKillThreshold" INTEGER NOT NULL DEFAULT 30,
    CONSTRAINT "GameStatsSettings_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GameStatsSettings_guildId_key" ON "GameStatsSettings"("guildId");

CREATE TABLE "ProfileGame" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "ProfileGameType" NOT NULL,
    "stats" TEXT[],
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProfileGame_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ProfileGame_guildId_idx" ON "ProfileGame"("guildId");

CREATE TABLE "PlayerGameStat" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "kills" INTEGER NOT NULL DEFAULT 0,
    "deaths" INTEGER NOT NULL DEFAULT 0,
    "wins" INTEGER NOT NULL DEFAULT 0,
    "prisonMonths" INTEGER NOT NULL DEFAULT 0,
    "arrests" INTEGER NOT NULL DEFAULT 0,
    "fines" INTEGER NOT NULL DEFAULT 0,
    "escapes" INTEGER NOT NULL DEFAULT 0,
    "days" INTEGER NOT NULL DEFAULT 0,
    "raids" INTEGER NOT NULL DEFAULT 0,
    "wipes" INTEGER NOT NULL DEFAULT 0,
    "headshotPct" INTEGER,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlayerGameStat_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "PlayerGameStat_guildId_userId_gameId_key" ON "PlayerGameStat"("guildId", "userId", "gameId");
CREATE INDEX "PlayerGameStat_guildId_gameId_idx" ON "PlayerGameStat"("guildId", "gameId");

CREATE TABLE "PlayerStatLog" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "gameId" TEXT NOT NULL,
    "kind" "PlayerStatLogKind" NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "imageUrl" TEXT,
    "status" "PlayerStatLogStatus" NOT NULL DEFAULT 'APPROVED',
    "reviewedBy" TEXT,
    "approvalChannelId" TEXT,
    "approvalMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlayerStatLog_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "PlayerStatLog_guildId_userId_gameId_idx" ON "PlayerStatLog"("guildId", "userId", "gameId");
CREATE INDEX "PlayerStatLog_guildId_status_idx" ON "PlayerStatLog"("guildId", "status");
