-- Applications: which application types show up in /apply
ALTER TABLE "ApplicationType" ADD COLUMN "slashCommand" BOOLEAN NOT NULL DEFAULT false;

