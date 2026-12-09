-- Squad Sign-ups
CREATE TABLE "SquadPost" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "channelId" TEXT NOT NULL,
    "creatorData" JSONB,
    "savedEmbedId" TEXT,
    "rsvpOptions" JSONB NOT NULL DEFAULT '[]',
    "maxSignups" INTEGER,
    "startsAt" TIMESTAMP(3),
    "vcEnabled" BOOLEAN NOT NULL DEFAULT false,
    "vcCategoryId" TEXT,
    "vcChannelId" TEXT,
    "vcCreatedAt" TIMESTAMP(3),
    "vcClosedAt" TIMESTAMP(3),
    "messageId" TEXT,
    "needsSync" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SquadPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SquadPost_guildId_idx" ON "SquadPost"("guildId");
CREATE INDEX "SquadPost_needsSync_idx" ON "SquadPost"("needsSync");

CREATE TABLE "SquadSignup" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "choice" TEXT NOT NULL,
    "signedUpAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SquadSignup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SquadSignup_postId_userId_key" ON "SquadSignup"("postId", "userId");
CREATE INDEX "SquadSignup_postId_idx" ON "SquadSignup"("postId");
ALTER TABLE "SquadSignup" ADD CONSTRAINT "SquadSignup_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SquadPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
