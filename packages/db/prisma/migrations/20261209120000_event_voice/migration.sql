-- Private voice channel for events
ALTER TABLE "Event" ADD COLUMN "vcEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Event" ADD COLUMN "vcCategoryId" TEXT;
ALTER TABLE "Event" ADD COLUMN "vcChannelId" TEXT;
ALTER TABLE "Event" ADD COLUMN "vcCreatedAt" TIMESTAMP(3);
ALTER TABLE "Event" ADD COLUMN "vcClosedAt" TIMESTAMP(3);
