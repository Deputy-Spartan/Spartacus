-- Stream Schedule: the post's style (clean = next up + big bold days, classic = a box per day).
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "schedulePostStyle" TEXT NOT NULL DEFAULT 'clean';
