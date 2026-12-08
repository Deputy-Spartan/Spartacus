CREATE TABLE "GameIntelConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "games" JSONB NOT NULL DEFAULT '{}',
    "panels" JSONB NOT NULL DEFAULT '{}',
    "boardChannelId" TEXT,
    "boardMessageId" TEXT,
    "boardRegion" TEXT NOT NULL DEFAULT 'eu',
    "playersChannelId" TEXT,
    "playersFormat" TEXT NOT NULL DEFAULT '🎮 ROB RUN: {count} playing',
    "alertGear" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "GameIntelConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GameIntelConfig_guildId_key" ON "GameIntelConfig"("guildId");