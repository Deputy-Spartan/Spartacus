-- Stream Schedule: one post (picture inside it), no pin unless switched on, and fewer Discord events.
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "schedulePin" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleEventsMode" TEXT NOT NULL DEFAULT 'next';
ALTER TABLE "StreamExtrasConfig" ALTER COLUMN "scheduleCalendarPlace" SET DEFAULT 'inside';
ALTER TABLE "StreamExtrasConfig" ALTER COLUMN "scheduleWeeksAhead" SET DEFAULT 0;
UPDATE "StreamExtrasConfig" SET "scheduleWeeksAhead" = 0, "scheduleCalendarPlace" = 'inside', "scheduleHash" = NULL;
