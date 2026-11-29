-- Stream Schedule: the calendar picture can sit outside the embed box, and the day picker is buttons OR a dropdown.
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleCalendarPlace" TEXT NOT NULL DEFAULT 'attached';
ALTER TABLE "StreamExtrasConfig" ALTER COLUMN "scheduleDayPicker" SET DEFAULT 'buttons';
UPDATE "StreamExtrasConfig" SET "scheduleDayPicker" = 'buttons' WHERE "scheduleDayPicker" = 'both';
