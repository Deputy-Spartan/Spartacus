-- Stream Schedule: the post is the calendar picture with how-to text (no day list).
ALTER TABLE "StreamExtrasConfig" ALTER COLUMN "schedulePostStyle" SET DEFAULT 'calendar';
UPDATE "StreamExtrasConfig" SET "schedulePostStyle" = 'calendar', "scheduleHash" = NULL WHERE "schedulePostStyle" = 'clean';
