CREATE TABLE "RaidAlertConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "style" TEXT NOT NULL DEFAULT 'tap',
    "panelChannelId" TEXT,
    "panelMessageId" TEXT,
    "bases" JSONB NOT NULL DEFAULT '["Main Base","North Outpost","Farm Base"]',
    "roleId" TEXT,
    "alertChannelId" TEXT,
    "panelTitle" TEXT NOT NULL DEFAULT '🚨 Base Under Attack?',
    "panelText" TEXT NOT NULL DEFAULT 'Tap a button to alert the team. Only use it for real raids.',
    "embedColor" TEXT NOT NULL DEFAULT '#da373c',
    "buttonColor" TEXT NOT NULL DEFAULT 'red',
    "savedEmbedId" TEXT,
    "cooldownSeconds" INTEGER NOT NULL DEFAULT 60,
    "undo" BOOLEAN NOT NULL DEFAULT true,
    "onMyWay" BOOLEAN NOT NULL DEFAULT true,
    "pressRoleId" TEXT,
    CONSTRAINT "RaidAlertConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RaidAlertConfig_guildId_key" ON "RaidAlertConfig"("guildId");

CREATE TABLE "RaidAlert" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "count" TEXT,
    "note" TEXT,
    "reporterId" TEXT NOT NULL,
    "coming" JSONB NOT NULL DEFAULT '[]',
    "over" BOOLEAN NOT NULL DEFAULT false,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RaidAlert_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "RaidAlert_guildId_createdAt_idx" ON "RaidAlert"("guildId", "createdAt");