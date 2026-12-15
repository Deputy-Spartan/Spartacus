CREATE TABLE "ApplicationJoinLink" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "typeId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "roleIds" JSONB NOT NULL DEFAULT '[]',
    "sendApp" BOOLEAN NOT NULL DEFAULT true,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ApplicationJoinLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ApplicationJoinLink_code_key" ON "ApplicationJoinLink"("code");
CREATE INDEX "ApplicationJoinLink_guildId_idx" ON "ApplicationJoinLink"("guildId");
