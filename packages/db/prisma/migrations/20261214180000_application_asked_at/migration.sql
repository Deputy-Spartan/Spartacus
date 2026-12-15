ALTER TABLE "ApplicationDraft" ADD COLUMN "askedAt" TIMESTAMP(3);
-- Drafts already in progress: their current question is already on screen.
UPDATE "ApplicationDraft" SET "askedAt" = CURRENT_TIMESTAMP WHERE "questionIndex" >= 0;
