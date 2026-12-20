-- Collection Check: the dashboard layout the owner publishes for every app
ALTER TABLE "CcSetting" ADD COLUMN "layout" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "layoutAt" TIMESTAMP(3);
