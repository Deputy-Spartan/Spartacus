CREATE TABLE "RobRunConfig" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "boardChannelId" TEXT,
    "boardMessageId" TEXT,
    "boardRegion" TEXT NOT NULL DEFAULT 'eu',
    "playersChannelId" TEXT,
    "playersFormat" TEXT NOT NULL DEFAULT '🎮 ROB RUN: {count} playing',
    "alertGear" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "RobRunConfig_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RobRunConfig_guildId_key" ON "RobRunConfig"("guildId");
