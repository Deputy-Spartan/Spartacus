-- 15 more logs
ALTER TABLE "LoggingConfig" ADD COLUMN "logGhostPings" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logMassMentions" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logJoinFlags" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logTimeoutEnds" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logJoinInvite" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logOnboarding" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logServerProfiles" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logVoiceTime" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logSoundboard" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LoggingConfig" ADD COLUMN "logVoiceStatus" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logPollVotes" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LoggingConfig" ADD COLUMN "logEventInterest" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logThreadActivity" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "logAnnouncePublish" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "LoggingConfig" ADD COLUMN "weeklyModReport" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "LoggingConfig" ADD COLUMN "reportDay" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "LoggingConfig" ADD COLUMN "reportHour" INTEGER NOT NULL DEFAULT 9;
ALTER TABLE "LoggingConfig" ADD COLUMN "reportTimeZone" TEXT NOT NULL DEFAULT 'America/New_York';
ALTER TABLE "LoggingConfig" ADD COLUMN "lastReportWeek" TEXT;

CREATE TABLE "VoiceSessionStart" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "since" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "VoiceSessionStart_pkey" PRIMARY KEY ("guildId","userId")
);

CREATE TABLE "TimeoutWatch" (
    "guildId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "until" TIMESTAMP(3) NOT NULL,
    "byId" TEXT,
    "reason" TEXT,
    CONSTRAINT "TimeoutWatch_pkey" PRIMARY KEY ("guildId","userId")
);
CREATE INDEX "TimeoutWatch_until_idx" ON "TimeoutWatch"("until");