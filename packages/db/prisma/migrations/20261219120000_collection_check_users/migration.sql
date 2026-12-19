CREATE TABLE "CcUser" (
    "id" TEXT NOT NULL,
    "discordUserId" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "avatar" TEXT,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approvedAt" TIMESTAMP(3),
    "lastSeenAt" TIMESTAMP(3),
    "appVersion" TEXT,

    CONSTRAINT "CcUser_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CcUser_discordUserId_key" ON "CcUser"("discordUserId");
