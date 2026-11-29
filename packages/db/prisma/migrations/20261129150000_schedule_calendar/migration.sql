-- Stream Schedule: a calendar picture, day buttons / dropdown, and Add to my calendar.
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleCalendar" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleCalendarLayout" TEXT NOT NULL DEFAULT 'month';
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleCalendarLook" TEXT NOT NULL DEFAULT 'steel';
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleDayPicker" TEXT NOT NULL DEFAULT 'both';
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleAddButton" BOOLEAN NOT NULL DEFAULT true;
