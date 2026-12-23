-- New Posts: YouTube/TikTok feeds, the posts made, and the Share button's choices.
CREATE TABLE "SocialFeed" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "avatar" TEXT,
    "channelId" TEXT NOT NULL,
    "message" TEXT NOT NULL DEFAULT '🎬 New {site} from **{name}**!',
    "pingRoleIds" JSONB NOT NULL DEFAULT '[]',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "shorts" BOOLEAN NOT NULL DEFAULT true,
    "accessToken" TEXT,
    "refreshToken" TEXT,
    "expiresAt" TIMESTAMP(3),
    "seen" JSONB NOT NULL DEFAULT '[]',
    "checkedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "addedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialFeed_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SocialFeed_guildId_idx" ON "SocialFeed"("guildId");
CREATE INDEX "SocialFeed_platform_enabled_idx" ON "SocialFeed"("platform", "enabled");

CREATE TABLE "SocialPost" (
    "id" TEXT NOT NULL,
    "guildId" TEXT NOT NULL,
    "feedId" TEXT,
    "site" TEXT NOT NULL,
    "link" TEXT NOT NULL,
    "title" TEXT,
    "channelId" TEXT NOT NULL,
    "messageId" TEXT,
    "postedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "SocialPost_guildId_createdAt_idx" ON "SocialPost"("guildId", "createdAt");
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_feedId_fkey" FOREIGN KEY ("feedId") REFERENCES "SocialFeed"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "SocialShareConfig" (
    "guildId" TEXT NOT NULL,
    "channelId" TEXT,
    "message" TEXT NOT NULL DEFAULT '🎬 New {site} post is up! Go show it some love.',
    "pingRoleIds" JSONB NOT NULL DEFAULT '[]',
    CONSTRAINT "SocialShareConfig_pkey" PRIMARY KEY ("guildId")
);