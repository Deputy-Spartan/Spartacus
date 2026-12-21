-- ROB RUN Tool: Discord update post + suggestion button
ALTER TABLE "CcSetting" ADD COLUMN "announceOn" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "CcSetting" ADD COLUMN "announceGuildId" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "announceChannelId" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "announcePingRoleId" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "suggestChannelId" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "whatsNew" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "lastNotes" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "lastAnnounced" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "lastAnnouncedAt" TIMESTAMP(3);
ALTER TABLE "CcSetting" ADD COLUMN "announceNow" BOOLEAN NOT NULL DEFAULT false;
