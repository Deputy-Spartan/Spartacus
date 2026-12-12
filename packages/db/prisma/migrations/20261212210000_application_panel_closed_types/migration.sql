-- Applications: switch single applications open or closed on a posted panel
ALTER TABLE "ApplicationPanel" ADD COLUMN "closedTypeIds" JSONB NOT NULL DEFAULT '[]';
