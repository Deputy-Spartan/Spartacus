ALTER TABLE "CcUser" ADD COLUMN "totalMinutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "totalScans" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "lastStats" JSONB,
ADD COLUMN "note" TEXT;

CREATE TABLE "CcDay" (
    "id" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL DEFAULT 0,
    "scans" INTEGER NOT NULL DEFAULT 0,
    "readMsSum" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "readCount" INTEGER NOT NULL DEFAULT 0,
    "openMsSum" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "openCount" INTEGER NOT NULL DEFAULT 0,
    "ramMbMax" INTEGER NOT NULL DEFAULT 0,
    "cpuMax" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "version" TEXT,

    CONSTRAINT "CcDay_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CcDay_discordUserId_day_key" ON "CcDay"("discordUserId", "day");
CREATE INDEX "CcDay_day_idx" ON "CcDay"("day");

CREATE TABLE "CcEvent" (
    "id" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "version" TEXT,

    CONSTRAINT "CcEvent_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CcEvent_at_idx" ON "CcEvent"("at");

CREATE TABLE "CcDownloadDay" (
    "day" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CcDownloadDay_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "CcSetting" (
    "id" TEXT NOT NULL DEFAULT 'main',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "pauseText" TEXT,
    "message" TEXT,
    "minVersion" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CcSetting_pkey" PRIMARY KEY ("id")
);
