CREATE TABLE "AlertButtonPresetList" (
    "guildId" TEXT NOT NULL,
    "presets" JSONB NOT NULL,
    CONSTRAINT "AlertButtonPresetList_pkey" PRIMARY KEY ("guildId")
);
INSERT INTO "AlertButtonPresetList" ("guildId", "presets") SELECT "guildId", "presets" FROM "RaidAlertConfig" WHERE "presets" IS NOT NULL;
ALTER TABLE "RaidAlertConfig" DROP COLUMN "presets";
DROP INDEX "RaidAlertConfig_guildId_key";
CREATE INDEX "RaidAlertConfig_guildId_idx" ON "RaidAlertConfig"("guildId");
ALTER TABLE "RaidAlertConfig" ADD COLUMN "name" TEXT NOT NULL DEFAULT 'Alert Buttons';
ALTER TABLE "RaidAlertConfig" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "RaidAlert" ADD COLUMN "panelId" TEXT;