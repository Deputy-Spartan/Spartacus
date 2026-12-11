CREATE TABLE "ImageGuardConfig" (
    "guildId" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ImageGuardConfig_pkey" PRIMARY KEY ("guildId")
);
