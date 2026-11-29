-- Stream Schedule: editable words and look for the post, the calendar picture and the website.
ALTER TABLE "StreamExtrasConfig" ADD COLUMN "scheduleLook" JSONB NOT NULL DEFAULT '{}';
