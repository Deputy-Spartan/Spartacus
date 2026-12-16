-- Restore button: snapshots of deleted roles and channels.
CREATE TABLE "DeletedThing" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "thingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "holderIds" TEXT[],
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "restoredAt" TIMESTAMP(3),
    "restoredId" TEXT,
    "restoredBy" TEXT,

    CONSTRAINT "DeletedThing_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeletedThing_guildId_deletedAt_idx" ON "DeletedThing"("guildId", "deletedAt");
CREATE INDEX "DeletedThing_guildId_thingId_idx" ON "DeletedThing"("guildId", "thingId");
