-- ROB RUN Tool: Teach & share (the owner's app pushes what it learned to every app)
ALTER TABLE "CcSetting" ADD COLUMN "teach" TEXT;
ALTER TABLE "CcSetting" ADD COLUMN "teachAt" TIMESTAMP(3);
ALTER TABLE "CcSetting" ADD COLUMN "teachVer" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "CcUser" ADD COLUMN "teachVer" INTEGER;
ALTER TABLE "CcUser" ADD COLUMN "teachAt" TIMESTAMP(3);
