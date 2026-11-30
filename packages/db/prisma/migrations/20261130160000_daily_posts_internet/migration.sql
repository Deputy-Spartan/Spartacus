-- AlterTable
ALTER TABLE "DailyPostConfig" ADD COLUMN     "useInternet" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DailyPostHistory" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "author" TEXT,
    "source" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DailyPostHistory_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DailyPostHistory_guildId_kind_postedAt_idx" ON "DailyPostHistory"("guildId", "kind", "postedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DailyPostHistory_guildId_kind_key_key" ON "DailyPostHistory"("guildId", "kind", "key");

