-- Stream Schedule becomes its own module, with streamers set up once, saved games and recent streams.
ALTER TYPE "ModuleKey" ADD VALUE 'STREAM_SCHEDULE';

ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleGames" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "StreamSlot" ADD COLUMN "streamerId" TEXT;
ALTER TABLE "StreamSlot" ADD COLUMN "skipDates" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "ScheduleStreamer" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "color" TEXT NOT NULL DEFAULT '#FF7A1A',
    "userId" TEXT,
    "socials" JSONB NOT NULL DEFAULT '[]',
    "game" TEXT,
    "title" TEXT,
    "startMinutes" INTEGER NOT NULL DEFAULT 1200,
    "durationMin" INTEGER NOT NULL DEFAULT 120,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ScheduleStreamer_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ScheduleStreamer_guildId_idx" ON "ScheduleStreamer"("guildId");

CREATE TABLE "ScheduleRecent" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "streamerId" TEXT NOT NULL,
    "game" TEXT,
    "title" TEXT,
    "startMinutes" INTEGER NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "lastDate" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ScheduleRecent_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ScheduleRecent_guildId_key_key" ON "ScheduleRecent"("guildId", "key");
CREATE INDEX "ScheduleRecent_guildId_updatedAt_idx" ON "ScheduleRecent"("guildId", "updatedAt");
