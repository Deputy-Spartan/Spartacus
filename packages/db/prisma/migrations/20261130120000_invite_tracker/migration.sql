-- Invite Tracker: settings, goals, joins, rewards and command uses; bonus giveaway tickets.
-- AlterTable
ALTER TABLE "GiveawayEntry" ADD COLUMN     "bonus" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "InviteTrackerConfig" (
    "guildId" TEXT NOT NULL,
    "commandName" TEXT NOT NULL DEFAULT 'invites',
    "commandDesc" TEXT NOT NULL DEFAULT 'See your invites and rewards',
    "discordCommandId" TEXT,
    "subs" JSONB NOT NULL DEFAULT '{"me":true,"user":true,"leaderboard":true,"link":true}',
    "lockChannelId" TEXT,
    "whoCanUse" TEXT NOT NULL DEFAULT 'everyone',
    "useRoleIds" JSONB NOT NULL DEFAULT '[]',
    "staffRoleIds" JSONB NOT NULL DEFAULT '[]',
    "leaderboardAccess" TEXT NOT NULL DEFAULT 'everyone',
    "replyPrivate" BOOLEAN NOT NULL DEFAULT true,
    "cooldownSec" INTEGER NOT NULL DEFAULT 10,
    "replyText" TEXT,
    "minAccountDays" INTEGER NOT NULL DEFAULT 7,
    "countLeft" BOOLEAN NOT NULL DEFAULT false,
    "countRejoins" BOOLEAN NOT NULL DEFAULT false,
    "staffReview" BOOLEAN NOT NULL DEFAULT false,
    "logChannelId" TEXT,
    "announceChannelId" TEXT,
    "linkChannelId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InviteTrackerConfig_pkey" PRIMARY KEY ("guildId")
);

-- CreateTable
CREATE TABLE "InviteGoal" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 3,
    "stayDays" INTEGER NOT NULL DEFAULT 7,
    "repeat" BOOLEAN NOT NULL DEFAULT false,
    "roleId" TEXT,
    "coins" INTEGER NOT NULL DEFAULT 0,
    "entries" INTEGER NOT NULL DEFAULT 0,
    "giveawayId" TEXT,
    "dm" BOOLEAN NOT NULL DEFAULT true,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteGoal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InviteJoin" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "inviterId" TEXT,
    "code" TEXT,
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leftAt" TIMESTAMP(3),
    "accountAt" TIMESTAMP(3) NOT NULL,
    "rejoin" BOOLEAN NOT NULL DEFAULT false,
    "memberName" TEXT,

    CONSTRAINT "InviteJoin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InviteReward" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "goalId" TEXT NOT NULL,
    "inviterId" TEXT NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "status" TEXT NOT NULL DEFAULT 'GIVEN',
    "entriesWaiting" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteReward_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InviteCommandUse" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sub" TEXT NOT NULL,
    "target" TEXT,
    "channelId" TEXT,
    "allowed" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteCommandUse_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "InviteGoal_guildId_idx" ON "InviteGoal"("guildId");

-- CreateIndex
CREATE INDEX "InviteJoin_guildId_inviterId_idx" ON "InviteJoin"("guildId", "inviterId");

-- CreateIndex
CREATE INDEX "InviteJoin_guildId_memberId_idx" ON "InviteJoin"("guildId", "memberId");

-- CreateIndex
CREATE INDEX "InviteJoin_guildId_joinedAt_idx" ON "InviteJoin"("guildId", "joinedAt");

-- CreateIndex
CREATE INDEX "InviteReward_guildId_createdAt_idx" ON "InviteReward"("guildId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "InviteReward_goalId_inviterId_round_key" ON "InviteReward"("goalId", "inviterId", "round");

-- CreateIndex
CREATE INDEX "InviteCommandUse_guildId_createdAt_idx" ON "InviteCommandUse"("guildId", "createdAt");

-- CreateTable
CREATE TABLE "InviteLinkOwner" (
    "code" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InviteLinkOwner_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "InviteLinkOwner_guildId_userId_idx" ON "InviteLinkOwner"("guildId", "userId");
