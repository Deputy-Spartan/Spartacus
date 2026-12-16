-- More log switches, a channel per kind of log, and searchable log history.
ALTER TABLE "LoggingConfig" ADD COLUMN "logDashboardChanges" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logCommands" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logPolls" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logReactions" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LoggingConfig" ADD COLUMN "logVoiceDetails" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LoggingConfig" ADD COLUMN "saveDeletedFiles" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logChannels" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "LogEntry" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "group" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "userIds" TEXT[],
    "channelIds" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogEntry_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "LogEntry_guildId_createdAt_idx" ON "LogEntry"("guildId", "createdAt");
CREATE INDEX "LogEntry_guildId_group_createdAt_idx" ON "LogEntry"("guildId", "group", "createdAt");
