-- ROB RUN Tool: Free / Paid / Owner only for each page and feature, and who has the paid plan
ALTER TABLE "CcUser" ADD COLUMN "plan" TEXT NOT NULL DEFAULT 'FREE';
ALTER TABLE "CcSetting" ADD COLUMN "access" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "accessAt" TIMESTAMP(3);
