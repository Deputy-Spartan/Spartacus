ALTER TABLE "TimerPost" ADD COLUMN "buttons" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TimerPost" ADD COLUMN "editRoleIds" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "TimerPost" ADD COLUMN "followClan" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "TimerPost" ADD COLUMN "clanServerId" INTEGER;

CREATE TABLE "InfoPost" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "title" TEXT NOT NULL DEFAULT '',
    "fields" JSONB NOT NULL DEFAULT '[]',
    "color" TEXT NOT NULL DEFAULT '#5865f2',
    "logoUrl" TEXT NOT NULL DEFAULT '',
    "bannerUrl" TEXT NOT NULL DEFAULT '',
    "footer" TEXT NOT NULL DEFAULT '',
    "editRoleIds" JSONB NOT NULL DEFAULT '[]',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InfoPost_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "InfoPost_guildId_idx" ON "InfoPost"("guildId");
