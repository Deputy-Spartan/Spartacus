-- Applications: opening message / question look, and roles changed on Accept
ALTER TABLE "ApplicationType" ADD COLUMN "flow" JSONB;
ALTER TABLE "ApplicationType" ADD COLUMN "acceptRoleIds" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "ApplicationType" ADD COLUMN "removeRoleIds" JSONB NOT NULL DEFAULT '[]';
